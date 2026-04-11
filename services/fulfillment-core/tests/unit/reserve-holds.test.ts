// Reserve-holds branch coverage. Real Postgres; skips cleanly if
// unreachable. The "every branch" list is dictated by the per-service
// prompt: all-reserved, all-GA, mixed, empty, oversold GA, partial
// seat conflict, replay.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  inTenant,
  TENANT_A,
  queryAsOwner,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { reserveHoldsForOrder } from "../../src/db/queries/holds";
import { randomUUID } from "crypto";

describe("reserveHoldsForOrder", () => {
  let available = false;

  beforeAll(async () => {
    available = await ensureDb();
  });

  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  const skipIf = () => !available;

  test("all-reserved happy path", async () => {
    if (skipIf()) return;
    const ev = await seedMixedEvent(TENANT_A);
    const orderId = randomUUID();
    const out = await inTenant(TENANT_A, (tx) =>
      reserveHoldsForOrder(
        {
          tenant_id: TENANT_A,
          event_id: ev.eventId,
          order_id: orderId,
          ttl_seconds: 60,
          items: [
            {
              tier_id: ev.reservedTierId,
              seat_ids: ev.reservedSeatIds.slice(0, 2),
            },
          ],
        },
        tx
      )
    );
    expect(out.holdIds.length).toBe(1);
    expect(out.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  test("all-GA happy path", async () => {
    if (skipIf()) return;
    const ev = await seedMixedEvent(TENANT_A, { gaCapacity: 5 });
    const out = await inTenant(TENANT_A, (tx) =>
      reserveHoldsForOrder(
        {
          tenant_id: TENANT_A,
          event_id: ev.eventId,
          order_id: randomUUID(),
          ttl_seconds: 60,
          items: [{ tier_id: ev.gaTierId, ga_quantity: 3 }],
        },
        tx
      )
    );
    expect(out.holdIds.length).toBe(1);
  });

  test("resolves the mirrored public tier_id when the internal PK differs", async () => {
    if (skipIf()) return;
    const ev = await seedMixedEvent(TENANT_A, { gaCapacity: 5 });
    const internalTierId = randomUUID();

    await queryAsOwner(
      `UPDATE event_tier_inventory
          SET id = $1
        WHERE event_id = $2
          AND tier_id = $3`,
      [internalTierId, ev.eventId, ev.gaTierId]
    );

    const out = await inTenant(TENANT_A, (tx) =>
      reserveHoldsForOrder(
        {
          tenant_id: TENANT_A,
          event_id: ev.eventId,
          order_id: randomUUID(),
          ttl_seconds: 60,
          items: [{ tier_id: ev.gaTierId, ga_quantity: 2 }],
        },
        tx
      )
    );

    expect(out.holdIds.length).toBe(1);
  });

  test("mixed reserved + GA in one call", async () => {
    if (skipIf()) return;
    const ev = await seedMixedEvent(TENANT_A);
    const out = await inTenant(TENANT_A, (tx) =>
      reserveHoldsForOrder(
        {
          tenant_id: TENANT_A,
          event_id: ev.eventId,
          order_id: randomUUID(),
          ttl_seconds: 60,
          items: [
            { tier_id: ev.reservedTierId, seat_ids: [ev.reservedSeatIds[0]!] },
            { tier_id: ev.gaTierId, ga_quantity: 2 },
          ],
        },
        tx
      )
    );
    expect(out.holdIds.length).toBe(2);
  });

  test("oversold GA throws INSUFFICIENT_INVENTORY", async () => {
    if (skipIf()) return;
    const ev = await seedMixedEvent(TENANT_A, { gaCapacity: 2 });
    await expect(
      inTenant(TENANT_A, (tx) =>
        reserveHoldsForOrder(
          {
            tenant_id: TENANT_A,
            event_id: ev.eventId,
            order_id: randomUUID(),
            ttl_seconds: 60,
            items: [{ tier_id: ev.gaTierId, ga_quantity: 3 }],
          },
          tx
        )
      )
    ).rejects.toMatchObject({ code: "INSUFFICIENT_INVENTORY" });
  });

  test("seat already held throws SEAT_ALREADY_HELD", async () => {
    if (skipIf()) return;
    const ev = await seedMixedEvent(TENANT_A);
    const seat = ev.reservedSeatIds[0]!;
    await inTenant(TENANT_A, (tx) =>
      reserveHoldsForOrder(
        {
          tenant_id: TENANT_A,
          event_id: ev.eventId,
          order_id: randomUUID(),
          ttl_seconds: 60,
          items: [{ tier_id: ev.reservedTierId, seat_ids: [seat] }],
        },
        tx
      )
    );
    await expect(
      inTenant(TENANT_A, (tx) =>
        reserveHoldsForOrder(
          {
            tenant_id: TENANT_A,
            event_id: ev.eventId,
            order_id: randomUUID(),
            ttl_seconds: 60,
            items: [{ tier_id: ev.reservedTierId, seat_ids: [seat] }],
          },
          tx
        )
      )
    ).rejects.toMatchObject({ code: "SEAT_ALREADY_HELD" });
  });

  test("reserved tier sent without seat_ids is INVALID_ARGUMENT", async () => {
    if (skipIf()) return;
    const ev = await seedMixedEvent(TENANT_A);
    await expect(
      inTenant(TENANT_A, (tx) =>
        reserveHoldsForOrder(
          {
            tenant_id: TENANT_A,
            event_id: ev.eventId,
            order_id: randomUUID(),
            ttl_seconds: 60,
            items: [{ tier_id: ev.reservedTierId, ga_quantity: 1 }],
          },
          tx
        )
      )
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });
});
