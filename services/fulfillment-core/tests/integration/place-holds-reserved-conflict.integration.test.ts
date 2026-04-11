// Two concurrent reserves for the SAME seat from two different orders.
// Exactly one wins, the other fails with SEAT_ALREADY_HELD. Concurrency
// safety comes from the FOR UPDATE row lock on event_seats; the second
// transaction observes status='held' on commit and we throw.
//
// Renamed from `oversell-race.test.ts` (the same-seat case) to match
// the prompt's enumeration.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  inTenant,
  TENANT_A,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { reserveHoldsForOrder } from "../../src/db/queries/holds";
import { randomUUID } from "crypto";

describe("place-holds reserved conflict", () => {
  let available = false;
  beforeAll(async () => (available = await ensureDb()));
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  test("two concurrent reserves of the same seat → exactly one wins", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const seat = ev.reservedSeatIds[0]!;

    const attempts = await Promise.allSettled([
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
      ),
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
      ),
    ]);
    const ok = attempts.filter((a) => a.status === "fulfilled").length;
    const failed = attempts.filter((a) => a.status === "rejected");
    expect(ok).toBe(1);
    expect(failed.length).toBe(1);
    expect((failed[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "SEAT_ALREADY_HELD",
    });
  });
});
