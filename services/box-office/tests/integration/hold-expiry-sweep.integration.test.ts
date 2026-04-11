// Hold-expiry sweeper: an order in awaiting_payment with holds_expire_at
// in the past should be picked up by auth.find_expired_holds() and the
// release-holds compensator should advance it to payment_failed +
// release the seats on fulfillment-core.
//
// Carry-over from pass 2, rewired to use the wire-level mocks.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { sql } from "drizzle-orm";
import { withTenant, withOwner, withSystem } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import { OrderState } from "../../src/sagas/states";
import { releaseHoldsCompensator } from "../../src/sagas/compensators";
import {
  TENANT_A,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";
import { buildSagaRig, type SagaRig } from "../helpers/mockSaga";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

describe.if(hasDb)("hold-expiry sweep", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("expired hold → compensator → payment_failed + ReleaseHolds observed", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );
    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });

    // Force holds_expire_at into the past so the sweep helper picks
    // it up regardless of the prod TTL.
    await withOwner(async (tx) => {
      await tx.execute(
        sql`UPDATE orders SET holds_expire_at = now() - interval '1 minute' WHERE id = ${order.id}`,
      );
    });

    const expired = (await withSystem(async (tx) =>
      tx.execute(sql`
        SELECT order_id, tenant_id FROM auth.find_expired_holds(100)
      `),
    )) as unknown as Array<{ order_id: string; tenant_id: string }>;
    expect(expired.find((r) => r.order_id === order.id)).toBeDefined();

    // The sweeper would invoke releaseHoldsCompensator for each row.
    await releaseHoldsCompensator(rig.deps, {
      tenantId: TENANT_A,
      orderId: order.id,
      reason: "hold_expired",
      actor: "test:hold-expiry-sweep",
    });

    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.PAYMENT_FAILED);

    // Wire-level: the success mock observed a ReleaseHolds call.
    const releaseCalls = rig.fulfillment.calls.filter(
      (c) => c.method === "ReleaseHolds",
    );
    expect(releaseCalls.length).toBe(1);
  });
});

if (!hasDb) {
  test.skip("hold-expiry-sweep skipped — set DATABASE_URL to enable", () => {});
}
