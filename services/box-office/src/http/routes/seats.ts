// Seat-listing surface for the e2e suite:
//   GET /v1/events/:id/seats?status=available&limit=N
//
// Fulfillment-core owns event_seats and is the only writer. Box-office
// reads via the ListAvailableSeats RPC — the only supported status
// today is 'available'; the query parameter stays for future-proofing
// (held / issued filters will map to additional RPCs if the design
// requires them).

import { Hono } from "hono";
import { z } from "zod";
import { withTenant } from "../../db";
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
    const tenantId = c.get("tenantId" as never) as string;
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

    // Tenant-scoped event check so non-existent / cross-tenant ids 404
    // before the client call. Cheaper than paying the RPC cost to find
    // out nothing exists.
    const event = await withTenant({ tenantId }, (tx) => getEventById(tx, eventId));
    if (!event) return c.json({ error: "event not found" }, 404);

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
