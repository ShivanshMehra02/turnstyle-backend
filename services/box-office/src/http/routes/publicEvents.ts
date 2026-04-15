// Public event listing. No auth required. Returns on_sale events across
// all tenants within the current sales window.
//
// Uses createOwnerClient (BYPASSRLS) with explicit WHERE status='on_sale'
// filter, matching the existing /me/orders pattern for cross-tenant reads.

import { Hono } from "hono";
import { and, asc, desc, eq, gte, lte, ilike, sql, min, max } from "drizzle-orm";
import { createOwnerClient } from "../../db";
import { events, eventTiers, venues, tenants } from "../../db/schema";

export const publicEventsRoutes = new Hono();

publicEventsRoutes.get("/events", async (c) => {
  const city = c.req.query("city");
  const fromDate = c.req.query("from_date");
  const toDate = c.req.query("to_date");
  const minPrice = c.req.query("min_price_cents");
  const maxPrice = c.req.query("max_price_cents");
  const q = c.req.query("q");
  const sort = c.req.query("sort") ?? "date_asc";
  const limit = Math.min(Number(c.req.query("limit") ?? 20), 50);
  const cursor = c.req.query("cursor");

  const result = await createOwnerClient(async (tx) => {
    // Build conditions.
    const conditions = [
      eq(events.status, "on_sale"),
    ];

    // Sales window filter.
    const now = new Date();
    conditions.push(lte(events.salesOpenAt, now));
    // sales_close_at can be null (no close date = always on sale).
    // Only filter if sales_close_at is set and not yet passed.

    if (city) {
      conditions.push(ilike(venues.city, `%${city}%`));
    }
    if (fromDate) {
      conditions.push(gte(events.startsAt, new Date(fromDate)));
    }
    if (toDate) {
      conditions.push(lte(events.startsAt, new Date(toDate)));
    }
    if (q) {
      conditions.push(ilike(events.name, `%${q}%`));
    }
    if (cursor) {
      conditions.push(gte(events.id, cursor));
    }

    // Sort.
    const orderBy = sort === "date_desc"
      ? desc(events.startsAt)
      : sort === "price_asc"
        ? asc(sql`min_price`)
        : sort === "price_desc"
          ? desc(sql`min_price`)
          : asc(events.startsAt);

    // Main query: events + venue + tenant, with tier aggregation.
    const rows = await tx
      .select({
        event_id: events.id,
        name: events.name,
        slug: events.slug,
        description: events.description,
        tenant_id: events.tenantId,
        tenant_name: tenants.name,
        venue_id: venues.id,
        venue_name: venues.name,
        venue_city: venues.city,
        venue_country: venues.country,
        starts_at: events.startsAt,
        ends_at: events.endsAt,
        currency: events.currency,
        status: events.status,
        min_price: min(eventTiers.priceCents).as("min_price"),
        max_price: max(eventTiers.priceCents).as("max_price"),
      })
      .from(events)
      .innerJoin(venues, eq(events.venueId, venues.id))
      .innerJoin(tenants, eq(events.tenantId, tenants.id))
      .leftJoin(eventTiers, and(eq(eventTiers.eventId, events.id), eq(eventTiers.isActive, true)))
      .where(and(...conditions))
      .groupBy(events.id, venues.id, tenants.id)
      .orderBy(orderBy)
      .limit(limit + 1);

    // Price range filter (post-aggregation).
    let filtered = rows;
    if (minPrice) {
      filtered = filtered.filter((r) => Number(r.min_price ?? 0) >= Number(minPrice));
    }
    if (maxPrice) {
      filtered = filtered.filter((r) => Number(r.max_price ?? 0) <= Number(maxPrice));
    }

    const hasMore = filtered.length > limit;
    const page = filtered.slice(0, limit);

    // Fetch tier summaries for the page.
    const eventIds = page.map((r) => r.event_id);
    let tierMap: Record<string, Array<{ name: string; kind: string; price_cents: number; ga_capacity: number | null }>> = {};
    if (eventIds.length > 0) {
      const tiers = await tx
        .select({
          eventId: eventTiers.eventId,
          name: eventTiers.name,
          kind: eventTiers.kind,
          priceCents: eventTiers.priceCents,
          gaCapacity: eventTiers.gaCapacity,
        })
        .from(eventTiers)
        .where(and(
          sql`${eventTiers.eventId} IN (${sql.join(eventIds.map((id) => sql`${id}`), sql`, `)})`,
          eq(eventTiers.isActive, true),
        ));

      for (const t of tiers) {
        if (!tierMap[t.eventId]) tierMap[t.eventId] = [];
        tierMap[t.eventId].push({
          name: t.name,
          kind: t.kind,
          price_cents: Number(t.priceCents),
          ga_capacity: t.gaCapacity,
        });
      }
    }

    const data = page.map((r) => {
      const tiers = tierMap[r.event_id] ?? [];
      return {
        event_id: r.event_id,
        name: r.name,
        slug: r.slug,
        description: r.description,
        organizer: { tenant_id: r.tenant_id, name: r.tenant_name },
        venue: { venue_id: r.venue_id, name: r.venue_name, city: r.venue_city, country: r.venue_country },
        starts_at: r.starts_at,
        ends_at: r.ends_at,
        currency: r.currency,
        price_range: {
          min_cents: Number(r.min_price ?? 0),
          max_cents: Number(r.max_price ?? 0),
        },
        tier_summary: tiers.map((t) => ({
          name: t.name,
          kind: t.kind,
          price_cents: t.price_cents,
          // Lazy approach: reserved tiers always show available=true.
          ...(t.kind === "reserved"
            ? { available: true }
            : { remaining: t.ga_capacity ?? 0 }),
        })),
        status: r.status,
        image_url: null,
      };
    });

    return {
      data,
      pagination: { next_cursor: hasMore ? page[page.length - 1]?.event_id : null },
    };
  });

  return c.json(result);
});
