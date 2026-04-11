// Crash-recovery worker test. Inserts an order parked in
// payment_succeeded with a stale updated_at, then directly invokes
// auth.find_stuck_orders + saga.resume() to mirror what the BullMQ
// worker does on each sweep. We drive the worker logic synchronously
// to keep the test self-contained — booting the real BullMQ worker
// would require Redis and timing assertions that don't add coverage.
//
// First resume() should drive the order to issued via IssueTickets
// (the success mock returns was_already_issued=false the first time).
// Second resume() against the SAME order is a no-op (terminal state).
//
// This is the test that proves the round-1 walkthrough's "what if we
// crash between charge and issue?" answer.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { sql } from "drizzle-orm";
import { withTenant, withOwner, withSystem } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import { OrderState } from "../../src/sagas/states";
import {
  TENANT_A,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";
import { buildSagaRig, type SagaRig } from "../helpers/mockSaga";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

interface StuckRow {
  order_id: string;
  tenant_id: string;
  status: string;
  payment_intent_id: string | null;
  last_saga_attempt: number;
}

describe.if(hasDb)("crash-recovery worker", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("stuck payment_succeeded order → resume drives to issued; second pass is no-op", async () => {
    // 1. Seed an order at payment_succeeded with a stale updated_at.
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    // Hand-roll the state into payment_succeeded with a stale
    // updated_at so the helper picks it up. Bumping last_saga_attempt
    // mirrors what the orchestrator would have done across the
    // submit() + advanceToIssued step 1 transitions.
    await withOwner(async (tx) => {
      await tx.execute(sql`
        UPDATE orders
           SET status = 'payment_succeeded',
               last_saga_attempt = 2,
               payment_intent_id = 'pi_recover',
               updated_at = now() - interval '10 minutes'
         WHERE id = ${order.id}
      `);
    });

    // 2. The crash-recovery helper finds it (grace = 0 forces every row
    //    to qualify, no race with prod's 60s grace window).
    const stuck = (await withSystem(async (tx) =>
      tx.execute(sql`
        SELECT order_id, tenant_id, status, payment_intent_id, last_saga_attempt
          FROM auth.find_stuck_orders(50, 0)
      `),
    )) as unknown as StuckRow[];
    const matching = stuck.find((r) => r.order_id === order.id);
    expect(matching).toBeDefined();
    expect(matching!.status).toBe(OrderState.PAYMENT_SUCCEEDED);

    // 3. Drive resume(). This is what the BullMQ worker would do for
    //    each row the helper returned.
    await rig.saga.resume({
      tenantId: matching!.tenant_id,
      orderId: matching!.order_id,
    });

    let row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.ISSUED);

    // The fulfillment success mock observed exactly one IssueTickets
    // call with the bumped attempt counter.
    const issueCalls = rig.fulfillment.calls.filter((c) => c.method === "IssueTickets");
    expect(issueCalls.length).toBe(1);
    expect(issueCalls[0]?.idempotencyKey).toBe(`issue:${order.id}:3`);

    // 4. Second resume() against the now-terminal order is a no-op.
    //    The helper would not normally return it (terminal states are
    //    excluded from auth.find_stuck_orders) but resume() must
    //    defend against a race where two workers grab the same row.
    await rig.saga.resume({
      tenantId: TENANT_A,
      orderId: order.id,
    });
    row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.ISSUED);
    // Still exactly one IssueTickets call — no duplicate forward step.
    const issueCalls2 = rig.fulfillment.calls.filter((c) => c.method === "IssueTickets");
    expect(issueCalls2.length).toBe(1);
  });
});

if (!hasDb) {
  test.skip("order-crash-recovery skipped — set DATABASE_URL to enable", () => {});
}
