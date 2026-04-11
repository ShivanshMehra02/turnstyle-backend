// GA oversell race. Twenty concurrent reservations against a tier with
// capacity=10. Exactly 10 must succeed and exactly 10 must fail with
// INSUFFICIENT_INVENTORY. This is the load-bearing test for the atomic
// UPDATE in src/db/queries/holds.ts; if anyone "simplifies" that
// branch back into a load + save, this test starts overselling.
//
// Renamed from `oversell-race.test.ts` to match the prompt's
// enumeration in docs/prompts/post-bootstrap/04-fulfillment-core.md.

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

describe("place-holds GA oversell", () => {
  let available = false;
  beforeAll(async () => (available = await ensureDb()));
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  test("20 concurrent GA reserves against capacity=10 → exactly 10 win", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A, { gaCapacity: 10 });

    const attempts = await Promise.allSettled(
      Array.from({ length: 20 }).map(() =>
        inTenant(TENANT_A, (tx) =>
          reserveHoldsForOrder(
            {
              tenant_id: TENANT_A,
              event_id: ev.eventId,
              order_id: randomUUID(),
              ttl_seconds: 60,
              items: [{ tier_id: ev.gaTierId, ga_quantity: 1 }],
            },
            tx
          )
        )
      )
    );

    const fulfilled = attempts.filter((a) => a.status === "fulfilled").length;
    const rejected = attempts.filter((a) => a.status === "rejected");
    expect(fulfilled).toBe(10);
    expect(rejected.length).toBe(10);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toMatchObject({
        code: "INSUFFICIENT_INVENTORY",
      });
    }
  });
});
