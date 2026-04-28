// Admin event CRUD routes. Mounted under /v1/admin/events with staff JWT.
//
// Scoping:
//   - Platform admins (turnstyle) operate in owner pool across tenants.
//     They can target a specific tenant by supplying X-Tenant-Id, or —
//     for creates — supplying `tenant_id` in the body.
//   - Tenant staff operate only in their JWT tenant; X-Tenant-Id is
//     ignored upstream in staffJwtMiddleware.
// The pool + tenantId plumbing is centralized in adminScope().
//
// Surfaces:
//   POST   /events                      — create event + tiers
//   PUT    /events/:eventId             — update event (draft only)
//   POST   /events/:eventId/tiers       — add tier (draft only)
//   PUT    /events/:eventId/tiers/:id   — update tier
//   POST   /events/:eventId/publish     — draft → on_sale
//   POST   /events/:eventId/cancel      — → cancelled
//   POST   /events/:eventId/complete    — → completed
//   POST   /events/:eventId/reschedule   — new date/time (+ optional venue)

import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { eq, and, sql, inArray, type SQL } from "drizzle-orm";
import { withTenant, createOwnerClient } from "../../db";
import {
  events,
  eventTiers,
  eventTierSections,
  venues,
  sections,
  orders,
  eventReschedules,
  tenants,
} from "../../db/schema";
import type { Queues } from "../../workers/queues";
import { idempotency } from "../middleware/idempotency";
import { adminScope, requireWriteTenant } from "../middleware/adminScope";
import { buildOutboundCtx } from "../../grpc/utils/context";
import { validateTransition, type EventStatus } from "../../lib/event-state-machine";
import type { FulfillmentClientWrapper } from "../../grpc/clients/fulfillment";
import type { Tx } from "../../db";

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 128);
}

// Narrow events/tiers by id + (optional) tenantId. In cross-tenant
// platform-admin mode tenantId is null so we drop the tenant filter.
function eventWhere(eventId: string, tenantId: string | null): SQL {
  return tenantId
    ? and(eq(events.id, eventId), eq(events.tenantId, tenantId))!
    : eq(events.id, eventId);
}

export function adminEventsRoutes(deps: {
  fulfillment: FulfillmentClientWrapper;
  queues?: Queues;
}) {
  const r = new Hono();

  // ── Create event ──
  // Platform admins supply the target tenant via X-Tenant-Id OR body.tenant_id.
  // Idempotency is scoped to the effective tenant; the resolver below
  // prefers the context tenant (set by staffJwtMiddleware) and falls
  // back to body.tenant_id for cross-tenant creates.
  r.post(
    "/events",
    idempotency({
      scope: "create-event",
      required: true,
      tenantResolver: async (c, rawBody) => {
        const ctxTenant = c.get("tenantId" as never) as string | null;
        if (ctxTenant) return ctxTenant;
        try {
          const body = JSON.parse(rawBody || "null");
          if (body && typeof body === "object" && typeof body.tenant_id === "string") {
            return body.tenant_id;
          }
        } catch {
          // fall through
        }
        return null;
      },
    }),
    async (c) => {
      const correlationId = c.get("correlationId" as never) as string;
      const body = await c.req.json();

      let tenantId: string;
      try {
        tenantId = requireWriteTenant(c, body.tenant_id);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }

      if (body.sales_open_at && body.starts_at && new Date(body.starts_at) <= new Date(body.sales_open_at)) {
        return c.json({ error: "starts_at must be after sales_open_at" }, 400);
      }
      if (body.starts_at && body.ends_at && new Date(body.ends_at) <= new Date(body.starts_at)) {
        return c.json({ error: "ends_at must be after starts_at" }, 400);
      }
      if (body.sales_close_at && body.starts_at && new Date(body.sales_close_at) > new Date(body.starts_at)) {
        return c.json({ error: "sales_close_at must be before or equal to starts_at" }, 400);
      }
      if (body.tiers !== undefined && !Array.isArray(body.tiers)) {
        return c.json({ error: "tiers must be an array" }, 400);
      }
      const tiers: any[] = Array.isArray(body.tiers) ? body.tiers : [];

      const venue = await createOwnerClient(async (tx) => {
        const rows = await tx.select().from(venues).where(eq(venues.id, body.venue_id)).limit(1);
        return rows[0];
      });
      if (!venue) return c.json({ error: "venue not found" }, 400);

      const allSectionIds = tiers.flatMap((t: any) => t.section_ids ?? []);
      if (allSectionIds.length > 0) {
        const uniqueIds = new Set(allSectionIds);
        if (uniqueIds.size !== allSectionIds.length) {
          return c.json({ error: "section_ids overlap across tiers" }, 400);
        }
        const validSections = await createOwnerClient(async (tx) =>
          tx.select({ id: sections.id }).from(sections)
            .where(and(eq(sections.venueId, body.venue_id), inArray(sections.id, allSectionIds))),
        );
        if (validSections.length !== uniqueIds.size) {
          return c.json({ error: "one or more section_ids do not belong to the specified venue" }, 400);
        }
      }

      const result = await withTenant({ tenantId }, async (tx) => {
        const eventId = randomUUID();
        const slug = slugify(body.name || "event");

        await tx.insert(events).values({
          id: eventId,
          tenantId,
          venueId: body.venue_id,
          slug,
          name: body.name,
          description: body.description ?? null,
          status: "draft",
          startsAt: new Date(body.starts_at),
          endsAt: new Date(body.ends_at),
          salesOpenAt: body.sales_open_at ? new Date(body.sales_open_at) : null,
          salesCloseAt: body.sales_close_at ? new Date(body.sales_close_at) : null,
          currency: body.currency ?? "USD",
        });

        const tierRows = [];
        for (const tier of tiers) {
          const tierId = randomUUID();
          await tx.insert(eventTiers).values({
            id: tierId,
            tenantId,
            eventId,
            name: tier.name,
            kind: tier.kind,
            priceCents: tier.price_cents,
            currency: body.currency ?? "USD",
            gaCapacity: tier.kind === "ga" ? (tier.ga_capacity ?? null) : null,
            sortOrder: tier.sort_order ?? 0,
            isActive: true,
          });

          if (tier.kind === "reserved" && Array.isArray(tier.section_ids)) {
            for (const sectionId of tier.section_ids) {
              await tx.insert(eventTierSections).values({
                tenantId,
                eventId,
                tierId,
                sectionId,
              });
            }
          }

          tierRows.push({
            tier_id: tierId,
            name: tier.name,
            kind: tier.kind,
            price_cents: tier.price_cents,
            section_ids: tier.section_ids ?? [],
            ga_capacity: tier.ga_capacity ?? null,
            sort_order: tier.sort_order ?? 0,
            is_active: true,
          });
        }

        const [created] = await tx.select().from(events).where(eq(events.id, eventId));
        return { event: created, tiers: tierRows, eventId };
      });

      const createdEvent = result.event;
      if (!createdEvent) {
        return c.json({ error: "failed to create event" }, 500);
      }

      if (result.tiers.length > 0) {
        try {
          const ctx = buildOutboundCtx({
            tenantId,
            actorId: c.get("userId" as never) as string,
            correlationId,
            idempotencyKey: `upsert-inventory:${result.eventId}:v1`,
          });
          await deps.fulfillment.upsertEventInventory(ctx, {
            eventId: result.eventId,
            venueId: body.venue_id,
            version: 1,
            startsAt: createdEvent.startsAt ?? undefined,
            endsAt: createdEvent.endsAt ?? undefined,
            tiers: result.tiers.map((t) => ({
              tier_id: t.tier_id,
              display_name: t.name,
              ...(t.kind === "reserved"
                ? { reserved: { section_ids: t.section_ids } }
                : { general_admission: { capacity: t.ga_capacity ?? 0 } }),
            })),
          });
        } catch {
          // fulfillment sync is best-effort on create; reconciler will retry.
        }
      }

      return c.json({
        event_id: createdEvent.id,
        tenant_id: createdEvent.tenantId,
        name: createdEvent.name,
        slug: createdEvent.slug,
        venue_id: createdEvent.venueId,
        status: createdEvent.status,
        starts_at: createdEvent.startsAt,
        ends_at: createdEvent.endsAt,
        sales_open_at: createdEvent.salesOpenAt,
        sales_close_at: createdEvent.salesCloseAt,
        currency: createdEvent.currency,
        tiers: result.tiers,
        version: 1,
        created_at: createdEvent.createdAt,
      }, 201);
    },
  );

  // ── Update event (draft only) ──
  r.put("/events/:eventId", async (c) => {
    const eventId = c.req.param("eventId");
    const body = await c.req.json();

    const result = await adminScope(c, async (tx, tenantId) => {
      const [event] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
      if (!event) return { error: "not found", status: 404 as const };
      if (event.status !== "draft") {
        return { error: "event is published, only status changes allowed", status: 409 as const };
      }
      if (body.expected_version !== undefined && event.version !== body.expected_version) {
        return { error: "version conflict", status: 409 as const };
      }

      const updates: Record<string, unknown> = {
        updatedAt: new Date(),
        version: sql`${events.version} + 1`,
      };
      if (body.name !== undefined) updates.name = body.name;
      if (body.description !== undefined) updates.description = body.description;
      if (body.starts_at !== undefined) updates.startsAt = new Date(body.starts_at);
      if (body.ends_at !== undefined) updates.endsAt = new Date(body.ends_at);
      if (body.sales_open_at !== undefined) updates.salesOpenAt = new Date(body.sales_open_at);
      if (body.sales_close_at !== undefined) updates.salesCloseAt = new Date(body.sales_close_at);

      await tx.update(events).set(updates).where(eq(events.id, eventId));
      const [updated] = await tx.select().from(events).where(eq(events.id, eventId));
      return { event: updated };
    });

    if ("error" in result) return c.json({ error: result.error }, result.status);
    return c.json(result.event);
  });

  // ── Add tier ──
  r.post("/events/:eventId/tiers", async (c) => {
    const eventId = c.req.param("eventId");
    const body = await c.req.json();

    const result = await adminScope(c, async (tx, tenantId) => {
      const [event] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
      if (!event) return { error: "not found", status: 404 as const };
      if (event.status !== "draft") {
        return { error: "can only add tiers to draft events", status: 409 as const };
      }

      const tierId = randomUUID();
      await tx.insert(eventTiers).values({
        id: tierId,
        tenantId: event.tenantId,
        eventId,
        name: body.name,
        kind: body.kind,
        priceCents: body.price_cents,
        currency: event.currency,
        gaCapacity: body.kind === "ga" ? (body.ga_capacity ?? null) : null,
        sortOrder: body.sort_order ?? 0,
        isActive: true,
      });

      if (body.kind === "reserved" && Array.isArray(body.section_ids)) {
        for (const sectionId of body.section_ids) {
          await tx.insert(eventTierSections).values({
            tenantId: event.tenantId,
            eventId,
            tierId,
            sectionId,
          });
        }
      }

      return {
        tier: {
          tier_id: tierId,
          name: body.name,
          kind: body.kind,
          price_cents: body.price_cents,
          section_ids: body.section_ids ?? [],
          ga_capacity: body.ga_capacity ?? null,
          sort_order: body.sort_order ?? 0,
          is_active: true,
        },
      };
    });

    if ("error" in result) return c.json({ error: result.error }, result.status);
    return c.json(result.tier, 201);
  });

  // ── Update tier ──
  r.put("/events/:eventId/tiers/:tierId", async (c) => {
    const eventId = c.req.param("eventId");
    const tierId = c.req.param("tierId");
    const body = await c.req.json();

    const result = await adminScope(c, async (tx, tenantId) => {
      const [event] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
      if (!event) return { error: "event not found", status: 404 as const };

      const [tier] = await tx.select().from(eventTiers)
        .where(and(eq(eventTiers.id, tierId), eq(eventTiers.eventId, eventId)));
      if (!tier) return { error: "tier not found", status: 404 as const };

      if (body.expected_version !== undefined && tier.version !== body.expected_version) {
        return { error: "version conflict", status: 409 as const };
      }

      if (event.status !== "draft") {
        if (body.kind !== undefined || body.section_ids !== undefined) {
          return { error: "cannot change kind or sections on published event", status: 409 as const };
        }
      }

      const updates: Record<string, unknown> = {
        version: sql`${eventTiers.version} + 1`,
      };
      if (body.name !== undefined) updates.name = body.name;
      if (body.price_cents !== undefined) updates.priceCents = body.price_cents;
      if (body.is_active !== undefined) updates.isActive = body.is_active;
      if (body.sort_order !== undefined) updates.sortOrder = body.sort_order;

      if (event.status === "draft") {
        if (body.kind !== undefined) updates.kind = body.kind;
        if (body.ga_capacity !== undefined) updates.gaCapacity = body.ga_capacity;

        if (Array.isArray(body.section_ids)) {
          await tx.delete(eventTierSections)
            .where(and(
              eq(eventTierSections.tierId, tierId),
              eq(eventTierSections.eventId, eventId),
            ));
          for (const sectionId of body.section_ids) {
            await tx.insert(eventTierSections).values({
              tenantId: event.tenantId,
              eventId,
              tierId,
              sectionId,
            });
          }
        }
      }

      await tx.update(eventTiers).set(updates).where(eq(eventTiers.id, tierId));

      const [updated] = await tx.select().from(eventTiers).where(eq(eventTiers.id, tierId));
      return { tier: updated };
    });

    if ("error" in result) return c.json({ error: result.error }, result.status);
    return c.json(result.tier);
  });

  // ── Publish (draft → on_sale) ──
  r.post("/events/:eventId/publish", async (c) => {
    const eventId = c.req.param("eventId");

    const result = await adminScope(c, async (tx, tenantId) => {
      const [event] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
      if (!event) return { error: "not found", status: 404 as const };

      try {
        validateTransition(event.status as EventStatus, "on_sale");
      } catch (err: any) {
        return { error: err.message, status: 409 as const };
      }

      const tiers = await tx.select().from(eventTiers)
        .where(and(eq(eventTiers.eventId, eventId), eq(eventTiers.isActive, true)));
      if (tiers.length === 0) {
        return { error: "event has no active tiers", status: 409 as const };
      }
      if (!event.salesOpenAt) {
        return { error: "sales_open_at must be set before publishing", status: 409 as const };
      }

      await tx.update(events)
        .set({ status: "on_sale", updatedAt: new Date() })
        .where(eq(events.id, eventId));

      const [updated] = await tx.select().from(events).where(eq(events.id, eventId));
      return { event: updated };
    });

    if ("error" in result) return c.json({ error: result.error }, result.status);
    return c.json(result.event);
  });

  // ── Cancel ──
  r.post("/events/:eventId/cancel", async (c) => {
    const eventId = c.req.param("eventId");

    const result = await adminScope(c, async (tx, tenantId) => {
      const [event] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
      if (!event) return { error: "not found", status: 404 as const };

      try {
        validateTransition(event.status as EventStatus, "cancelled");
      } catch (err: any) {
        return { error: err.message, status: 409 as const };
      }

      const issuedCount = await countIssuedOrders(tx, eventId);
      if (issuedCount > 0) {
        return { error: "cannot cancel event with issued orders — refund them first", status: 409 as const };
      }

      await tx.update(events)
        .set({ status: "cancelled", updatedAt: new Date() })
        .where(eq(events.id, eventId));

      const [updated] = await tx.select().from(events).where(eq(events.id, eventId));
      return { event: updated };
    });

    if ("error" in result) return c.json({ error: result.error }, result.status);
    return c.json(result.event);
  });

  // ── Complete ──
  r.post("/events/:eventId/complete", async (c) => {
    const eventId = c.req.param("eventId");

    const result = await adminScope(c, async (tx, tenantId) => {
      const [event] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
      if (!event) return { error: "not found", status: 404 as const };

      try {
        validateTransition(event.status as EventStatus, "completed");
      } catch (err: any) {
        return { error: err.message, status: 409 as const };
      }

      if (new Date(event.startsAt) > new Date()) {
        return { error: "cannot complete event before starts_at", status: 409 as const };
      }

      await tx.update(events)
        .set({ status: "completed", updatedAt: new Date() })
        .where(eq(events.id, eventId));

      const [updated] = await tx.select().from(events).where(eq(events.id, eventId));
      return { event: updated };
    });

    if ("error" in result) return c.json({ error: result.error }, result.status);
    return c.json(result.event);
  });

  // ── Reschedule (inventory + fulfillment) ──
  r.post(
    "/events/:eventId/reschedule",
    idempotency({ scope: "event-reschedule", required: true }),
    async (c) => {
      const eventIdRaw = c.req.param("eventId");
      if (!eventIdRaw) {
        return c.json({ error: "missing event id" }, 400);
      }
      const eventId = eventIdRaw;
      const raw = await c.req.json().catch(() => ({}));
      const correlationId = c.get("correlationId" as never) as string;
      const actorId =
        (c.get("userId" as never) as string | undefined) ?? "staff:unknown";

      const startsAt = new Date(raw.starts_at);
      const endsAt = new Date(raw.ends_at);
      if (!raw.starts_at || !raw.ends_at || Number.isNaN(+startsAt) || Number.isNaN(+endsAt)) {
        return c.json(
          { error: "starts_at and ends_at are required ISO timestamps" },
          400,
        );
      }
      if (endsAt <= startsAt) {
        return c.json({ error: "ends_at must be after starts_at" }, 400);
      }

      const rescheduleId = randomUUID();

      const readPlan = await adminScope(c, async (tx, tenantId) => {
        const [ev] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
        if (!ev) return { err: "not_found" as const };
        if (ev.status !== "on_sale" && ev.status !== "sold_out") {
          return { err: "cannot_reschedule_from_status" as const };
        }

        const [tenantRow] = await tx.select().from(tenants).where(eq(tenants.id, ev.tenantId));
        const refundWindowH =
          raw.refund_window_hours ?? tenantRow?.rescheduleRefundWindowHours ?? 72;

        const targetVenueId: string =
          typeof raw.venue_id === "string" ? raw.venue_id : ev.venueId;

        const [venue] = await tx.select().from(venues).where(eq(venues.id, targetVenueId));
        if (!venue) return { err: "venue_not_found" as const };

        const joinRows = await tx
          .select({ sid: eventTierSections.sectionId, vid: sections.venueId })
          .from(eventTierSections)
          .innerJoin(sections, eq(eventTierSections.sectionId, sections.id))
          .where(eq(eventTierSections.eventId, eventId));

        const venueChanged = targetVenueId !== ev.venueId;

        const allowedForFf = venueChanged
          ? [...new Set(joinRows.filter((r) => r.vid === targetVenueId).map((r) => r.sid))]
          : [];

        const orphans = joinRows.filter((r) => r.vid !== targetVenueId).map((r) => r.sid);

        const tenantForCtx = tenantId ?? ev.tenantId;

        return {
          ev,
          refundWindowH,
          targetVenueId,
          venueChanged,
          allowedForFf,
          orphans,
          tenantForCtx,
        };
      });

      if ("err" in readPlan) {
        if (readPlan.err === "not_found") return c.json({ error: "not found" }, 404);
        if (readPlan.err === "venue_not_found")
          return c.json({ error: "venue not found" }, 400);
        return c.json(
          { error: "only on_sale or sold_out events may be rescheduled" },
          409,
        );
      }

      const tenantForCtx = readPlan.tenantForCtx;
      const invVersion = readPlan.ev.version + 1;

      let ffTicketsRevoked = 0;
      try {
        const ctx = buildOutboundCtx({
          tenantId: tenantForCtx,
          actorId,
          correlationId,
          idempotencyKey: `reschedule:${eventId}:${rescheduleId}`,
        });
        const ff = await deps.fulfillment.applyEventReschedule(ctx, {
          eventId,
          startsAt,
          endsAt,
          venueId: readPlan.targetVenueId,
          inventoryVersion: invVersion,
          allowedSectionIds: readPlan.allowedForFf,
        });
        ffTicketsRevoked = ff.tickets_revoked_invalid_seats ?? 0;
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        return c.json({ error: "fulfillment reschedule failed", detail: msg }, 502);
      }

      const refundDeadline = new Date(
        Date.now() + readPlan.refundWindowH * 60 * 60 * 1000,
      );

      const written = await adminScope(c, async (tx, tenantId) => {
        const [ev] = await tx.select().from(events).where(eventWhere(eventId, tenantId));
        if (!ev) return { err: "not_found" as const };

        if (readPlan.orphans.length > 0) {
          await tx
            .delete(eventTierSections)
            .where(
              and(
                eq(eventTierSections.eventId, eventId),
                inArray(eventTierSections.sectionId, readPlan.orphans),
              ),
            );
        }

        await tx
          .update(events)
          .set({
            venueId: readPlan.targetVenueId,
            startsAt,
            endsAt,
            updatedAt: new Date(),
            version: sql`${events.version} + 1`,
          })
          .where(eq(events.id, eventId));

        await tx.insert(eventReschedules).values({
          id: rescheduleId,
          tenantId: ev.tenantId,
          eventId,
          status: "open",
          previousStartsAt: readPlan.ev.startsAt,
          previousEndsAt: readPlan.ev.endsAt,
          previousVenueId: readPlan.ev.venueId,
          newStartsAt: startsAt,
          newEndsAt: endsAt,
          newVenueId: readPlan.targetVenueId,
          refundDeadlineAt: refundDeadline,
          refundWindowHours: readPlan.refundWindowH,
          fulfillmentVersion: invVersion,
          ticketsRevokedFulfillment: ffTicketsRevoked,
        });

        await tx
          .update(orders)
          .set({ reschedulePendingUntil: refundDeadline })
          .where(and(eq(orders.eventId, eventId), eq(orders.status, "issued")));

        const [upd] = await tx.select().from(events).where(eq(events.id, eventId));
        return { event: upd };
      });

      if ("err" in written) {
        return c.json({ error: "not found during commit" }, 404);
      }

      deps.queues?.rescheduleNotify
        .add(
          "notify",
          { eventId, tenantId: readPlan.ev.tenantId, rescheduleId },
          { removeOnComplete: true },
        )
        .catch(() => {});
      deps.queues?.rescheduleFinalize
        .add(
          "finalize",
          {
            eventId,
            tenantId: readPlan.ev.tenantId,
            rescheduleId,
          },
          {
            delay: Math.max(0, refundDeadline.getTime() - Date.now()),
            removeOnComplete: true,
          },
        )
        .catch(() => {});

      return c.json(
        {
          reschedule_id: rescheduleId,
          event: "event" in written ? written.event : null,
          refund_deadline_at: refundDeadline.toISOString(),
          refund_window_hours: readPlan.refundWindowH,
          tickets_revoked_invalid_seats: ffTicketsRevoked,
        },
        200,
      );
    },
  );

  return r;
}

async function countIssuedOrders(tx: Tx, eventId: string): Promise<number> {
  const rows = await tx
    .select({ count: sql<number>`count(*)` })
    .from(orders)
    .where(and(eq(orders.eventId, eventId), eq(orders.status, "issued")));
  return Number(rows[0]?.count ?? 0);
}
