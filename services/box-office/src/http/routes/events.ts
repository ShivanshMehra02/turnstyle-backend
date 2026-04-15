// Catalog reads. Both endpoints are RLS-scoped: a buyer JWT can list any
// events the system exposes (the `events` table is tenant-scoped, so the
// authenticated role's policy filters by membership). For an MVP we run
// these as nucleus_services with the tenant from the JWT — same effect.

import { Hono } from "hono";
import { z } from "zod";
import { withTenant } from "../../db";
import {
  listEvents,
  getConsumedGaQuantityForTier,
  getEventById,
  getTierByIdForEvent,
  getTierForEventByKind,
  getTiersForEvent,
} from "../../db/queries/events";

export const eventsRoutes = new Hono();

export const tiersQuerySchema = z.object({
  kind: z.enum(["reserved", "ga"]).optional(),
});

eventsRoutes.get("/events", async (c) => {
  const tenantId = c.get("tenantId" as never) as string;
  const events = await withTenant({ tenantId }, (tx) => listEvents(tx));
  return c.json({ events });
});

eventsRoutes.get("/events/:id", async (c) => {
  const tenantId = c.get("tenantId" as never) as string;
  const id = c.req.param("id");
  const result = await withTenant({ tenantId }, async (tx) => {
    const event = await getEventById(tx, id);
    if (!event) return null;
    const tiers = await getTiersForEvent(tx, id);
    return { event, tiers };
  });
  if (!result) return c.json({ error: "not found" }, 404);
  return c.json(result);
});

eventsRoutes.get("/events/:id/tiers", async (c) => {
  const tenantId = c.get("tenantId" as never) as string;
  const eventId = c.req.param("id");
  const parsed = tiersQuerySchema.safeParse({ kind: c.req.query("kind") });
  if (!parsed.success) {
    return c.json({ error: "invalid query", details: parsed.error.format() }, 400);
  }

  const result = await withTenant({ tenantId }, async (tx) => {
    const event = await getEventById(tx, eventId);
    if (!event) return null;

    if (!parsed.data.kind) {
      const tiers = await getTiersForEvent(tx, eventId);
      return { tiers };
    }

    const tier = await getTierForEventByKind(tx, eventId, parsed.data.kind);
    if (!tier) return { tier: null };

    if (tier.kind !== "ga") {
      return {
        tierId: tier.id,
        kind: tier.kind,
        remaining: null,
      };
    }

    const consumed = await getConsumedGaQuantityForTier(tx, tier.id);
    const remaining = Math.max(0, Number(tier.gaCapacity ?? 0) - consumed);
    return {
      tierId: tier.id,
      kind: tier.kind,
      remaining,
    };
  });

  if (!result) return c.json({ error: "not found" }, 404);
  if ("tier" in result && result.tier === null) {
    return c.json({ error: "tier not found" }, 404);
  }
  return c.json(result);
});

eventsRoutes.get("/events/:id/tiers/:tierId", async (c) => {
  const tenantId = c.get("tenantId" as never) as string;
  const eventId = c.req.param("id");
  const tierId = c.req.param("tierId");

  const result = await withTenant({ tenantId }, async (tx) => {
    const event = await getEventById(tx, eventId);
    if (!event) return null;

    const tier = await getTierByIdForEvent(tx, eventId, tierId);
    if (!tier) return { tier: null };

    if (tier.kind !== "ga") {
      return {
        tierId: tier.id,
        kind: tier.kind,
        remaining: null,
      };
    }

    const consumed = await getConsumedGaQuantityForTier(tx, tier.id);
    const remaining = Math.max(0, Number(tier.gaCapacity ?? 0) - consumed);
    return {
      tierId: tier.id,
      kind: tier.kind,
      remaining,
    };
  });

  if (!result) return c.json({ error: "not found" }, 404);
  if ("tier" in result && result.tier === null) {
    return c.json({ error: "tier not found" }, 404);
  }
  return c.json(result);
});
