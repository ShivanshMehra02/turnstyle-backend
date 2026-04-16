// Seat-listing surface for the buyer flow + e2e suite:
//   GET /v1/events/:id/seats?status=available&limit=N
//
// Buyers are global — there is no tenant on the JWT. We resolve the
// event via the owner pool (any buyer can see any platform event),
// then derive the tenant from event.tenant_id for the downstream gRPC
// call into fulfillment-core (fulfillment-core requires a tenant in
// the outbound context for its own RLS).

import { Hono } from "hono";
import { z } from "zod";
import { createOwnerClient } from "../../db";
import { getEventById } from "../../db/queries/events";
import type { FulfillmentClientWrapper } from "../../grpc/clients/fulfillment";
import { buildOutboundCtx } from "../../grpc/utils/context";

export interface SeatRoutesDeps {
  fulfillment: FulfillmentClientWrapper;
}

export const seatsQuerySchema = z.object({
  status: z.enum(["available", "held", "issued", "all"]).default("available"),
  limit: z.coerce.number().int().positive().max(500).default(50),
  tierId: z.string().optional(),
});

export function seatsRoutes(deps: SeatRoutesDeps) {
  const r = new Hono();

  r.get("/events/:id/seats", async (c) => {
    const actorId =
      (c.get("actorId" as never) as string | undefined) ?? "system:box-office";
    const eventId = c.req.param("id");

    const parsed = seatsQuerySchema.safeParse({
      status: c.req.query("status"),
      limit: c.req.query("limit"),
      tierId: c.req.query("tier_id"),
    });
    if (!parsed.success) {
      return c.json({ error: "invalid query", details: parsed.error.format() }, 400);
    }

    // Owner-pool lookup of the event. Derives the tenant for the
    // downstream gRPC call — fulfillment-core still runs per-tenant.
    const event = await createOwnerClient((tx) => getEventById(tx, eventId));
    if (!event) return c.json({ error: "event not found" }, 404);
    const tenantId = event.tenantId;

    // Only 'available' is backed by a real RPC. For any other status
    // (held/issued/all) we 501 today — no e2e scenario exercises those
    // filters, and a stub would silently mislead callers.
    if (parsed.data.status !== "available") {
      return c.json(
        { error: "only status=available is supported", status: parsed.data.status },
        501,
      );
    }

    try {
      const ctx = buildOutboundCtx({
        tenantId,
        actorId,
        idempotencyKey: `list-seats:${tenantId}:${eventId}:${parsed.data.tierId ?? "all"}:${parsed.data.limit}`,
      });
      const resp = await deps.fulfillment.listAvailableSeats(ctx, {
        eventId,
        tierId: parsed.data.tierId,
        limit: parsed.data.limit,
      });
      const seats = (resp.seats ?? []).map((s) => ({
        id: s.seat_id,
        section_id: s.section_id,
        seat_label: s.seat_label,
        tier_id: s.tier_id,
        status: "available" as const,
      }));
      return c.json({ data: seats });
    } catch (err) {
      const e = err as Error & { code?: number };
      return c.json(
        { error: "fulfillment unavailable", detail: e.message },
        502,
      );
    }
  });

  return r;
}
