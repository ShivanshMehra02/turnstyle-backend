import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import env from "@env";
import { withOwner } from "../../db";
import { events, eventTiers, tenants, venues } from "../../db/schema";
import type { FulfillmentClientWrapper } from "../../grpc/clients/fulfillment";
import { buildOutboundCtx } from "../../grpc/utils/context";

const createGaEventSchema = z.object({
  tenantId: z.string().uuid(),
  gaCapacity: z.coerce.number().int().positive().max(10_000),
});

export interface TestFixtureRoutesDeps {
  fulfillment: FulfillmentClientWrapper;
}

export function testFixtureRoutes(deps: TestFixtureRoutesDeps) {
  const r = new Hono();

  r.post("/__test__/fixtures/ga-event", async (c) => {
    if (env.NODE_ENV === "production") {
      return c.json({ error: "not found" }, 404);
    }

    const parsed = createGaEventSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "invalid body", details: parsed.error.format() }, 400);
    }

    const fixture = await withOwner(async (tx) => {
      const tenant = await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.id, parsed.data.tenantId))
        .limit(1);
      if (!tenant[0]) return null;

      const venueId = crypto.randomUUID();
      const eventId = crypto.randomUUID();
      const tierId = crypto.randomUUID();
      const slugSuffix = eventId.slice(0, 8);
      const startsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const endsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000 + 3 * 60 * 60 * 1000);

      await tx.insert(venues).values({
        id: venueId,
        slug: `ga-fixture-${slugSuffix}`,
        name: `GA Fixture ${slugSuffix}`,
        city: "San Francisco",
        country: "US",
        timezone: "America/Los_Angeles",
      });

      await tx.insert(events).values({
        id: eventId,
        tenantId: parsed.data.tenantId,
        venueId,
        slug: `ga-fixture-event-${slugSuffix}`,
        name: `GA Fixture Event ${slugSuffix}`,
        status: "on_sale",
        startsAt,
        endsAt,
        currency: "USD",
      });

      await tx.insert(eventTiers).values({
        id: tierId,
        tenantId: parsed.data.tenantId,
        eventId,
        name: "Fixture GA",
        kind: "ga",
        priceCents: 2500,
        currency: "USD",
        gaCapacity: parsed.data.gaCapacity,
        sortOrder: 0,
        isActive: true,
      });

      return { venueId, eventId, tierId, startsAt, endsAt };
    });

    if (!fixture) return c.json({ error: "tenant not found" }, 404);

    const ctx = buildOutboundCtx({
      tenantId: parsed.data.tenantId,
      actorId: "system:box-office-test-fixture",
      idempotencyKey: `fixture:ga-event:${fixture.eventId}`,
    });
    await deps.fulfillment.upsertEventInventory(ctx, {
      eventId: fixture.eventId,
      venueId: fixture.venueId,
      version: 1,
      startsAt: fixture.startsAt,
      endsAt: fixture.endsAt,
      tiers: [
        {
          tier_id: fixture.tierId,
          display_name: "Fixture GA",
          general_admission: { capacity: parsed.data.gaCapacity },
        },
      ],
    });

    return c.json(
      {
        event: { id: fixture.eventId },
        tier: { id: fixture.tierId },
      },
      201,
    );
  });

  return r;
}
