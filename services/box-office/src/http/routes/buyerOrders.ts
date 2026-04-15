// Buyer order listing. Cross-tenant read scoped by buyer_id from JWT.
// Uses createOwnerClient (BYPASSRLS) with explicit WHERE buyer_id filter.
//
// Surface:
//   GET /orders — list orders for the authenticated buyer

import { Hono } from "hono";
import { and, asc, desc, eq, inArray, gte, sql } from "drizzle-orm";
import { createOwnerClient } from "../../db";
import { orders, events, venues, tenants } from "../../db/schema";

export const buyerOrderRoutes = new Hono();

buyerOrderRoutes.get("/orders", async (c) => {
  const buyerId = c.get("buyerId" as never) as string;
  if (!buyerId) {
    return c.json({ error: "buyer token required" }, 403);
  }

  // Reject staff tokens — they set userId but not buyerId in the standard
  // JWT middleware. If the caller has staffRoles, they are staff.
  const staffRoles = c.get("staffRoles" as never);
  if (staffRoles) {
    return c.json({ error: "staff tokens not allowed on buyer endpoints" }, 403);
  }

  const statusFilter = c.req.query("status");
  const sort = c.req.query("sort") ?? "date_desc";
  const limit = Math.min(Number(c.req.query("limit") ?? 20), 50);
  const cursor = c.req.query("cursor");

  const result = await createOwnerClient(async (tx) => {
    const conditions = [eq(orders.buyerId, buyerId)];

    if (statusFilter) {
      const statuses = statusFilter.split(",").map((s) => s.trim());
      conditions.push(inArray(orders.status, statuses));
    }
    if (cursor) {
      conditions.push(gte(orders.id, cursor));
    }

    const orderBy = sort === "date_asc"
      ? asc(orders.createdAt)
      : desc(orders.createdAt);

    const rows = await tx
      .select({
        order_id: orders.id,
        status: orders.status,
        total_cents: orders.totalCents,
        currency: orders.currency,
        created_at: orders.createdAt,
        event_id: events.id,
        event_name: events.name,
        event_starts_at: events.startsAt,
        venue_name: venues.name,
        venue_city: venues.city,
        tenant_id: tenants.id,
        tenant_name: tenants.name,
      })
      .from(orders)
      .innerJoin(events, eq(orders.eventId, events.id))
      .innerJoin(venues, eq(events.venueId, venues.id))
      .innerJoin(tenants, eq(orders.tenantId, tenants.id))
      .where(and(...conditions))
      .orderBy(orderBy)
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);

    const data = page.map((r) => ({
      order_id: r.order_id,
      event: {
        event_id: r.event_id,
        name: r.event_name,
        starts_at: r.event_starts_at,
        venue_name: r.venue_name,
        venue_city: r.venue_city,
      },
      organizer: { tenant_id: r.tenant_id, name: r.tenant_name },
      status: r.status,
      total_cents: Number(r.total_cents),
      currency: r.currency,
      created_at: r.created_at,
    }));

    return {
      data,
      pagination: { next_cursor: hasMore ? page[page.length - 1]?.order_id : null },
    };
  });

  return c.json(result);
});
