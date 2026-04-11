// Full saga happy path with the wire-level mocks (NOT the
// helpers/fakes.ts function fakes). This is the replacement for
// pass-2's order-flow.test.ts: same shape, but the fulfillment and
// payment counterparties are real in-process gRPC and HTTP servers
// loaded against the .proto / REST contracts. If this test passes, the
// orchestrator's outbound wire format matches what fulfillment-core
// and payment-gateway actually accept.
//
// Drives:
//   pending -> awaiting_payment -> payment_succeeded -> issued
//
// Asserts:
//   - terminal state is ISSUED with last_saga_attempt = 3
//   - the audit log in order_saga_events is monotonic and complete
//   - the fulfillment mock observed ReserveHolds, ConfirmHolds,
//     IssueTickets in order, each with a strictly-increasing
//     attempt-suffixed idempotency key
//   - the payment mock observed exactly one createIntent
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { sql } from "drizzle-orm";
import { eq, asc } from "drizzle-orm";
import { withTenant, withOwner } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import { OrderState } from "../../src/sagas/states";
import { orderSagaEvents } from "../../src/db/schema";
import {
  TENANT_A,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";
import { buildSagaRig, type SagaRig } from "../helpers/mockSaga";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

describe.if(hasDb)("order saga happy path (mocks)", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("submit -> webhook(success) drives order to issued", async () => {
    // 1. Draft order under tenant A.
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    // 2. submit() — pending -> awaiting_payment + ReserveHolds.
    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });

    let row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.AWAITING_PAYMENT);
    expect(row?.lastSagaAttempt).toBe(1);

    // 3. createPaymentIntent() against the payment success mock.
    const intent = await rig.saga.createPaymentIntent({
      tenantId: TENANT_A,
      orderId: order.id,
    });
    expect(intent.intentId).toMatch(/^pi_mock_/);

    // 4. Insert the inbox row directly (the worker would do this on
    //    receipt; we drive applyPaymentWebhook synchronously to keep
    //    the test self-contained).
    const inboxId = await withOwner(async (tx) => {
      const rows = (await tx.execute(sql`
        INSERT INTO payment_webhook_inbox
          (delivery_id, payment_intent_id, event_type, payload, signature)
        VALUES
          ('dlv-happy', ${intent.intentId}, 'payment_intent.succeeded', '{}'::jsonb, 'sig')
        RETURNING id
      `)) as unknown as Array<{ id: string }>;
      return rows[0]!.id;
    });

    await rig.saga.applyPaymentWebhook(inboxId);

    row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.ISSUED);
    expect(row?.lastSagaAttempt).toBe(3); // submit, payment_succeeded, issued

    // 5. Audit log: every transition recorded with monotonic attempt_n.
    const events = await withTenant({ tenantId: TENANT_A }, (tx) =>
      tx
        .select()
        .from(orderSagaEvents)
        .where(eq(orderSagaEvents.orderId, order.id))
        .orderBy(asc(orderSagaEvents.attemptN)),
    );
    expect(events.map((e) => `${e.fromStatus}->${e.toStatus}`)).toEqual([
      "pending->awaiting_payment",
      "awaiting_payment->payment_succeeded",
      "payment_succeeded->issued",
    ]);
    expect(events.map((e) => e.attemptN)).toEqual([1, 2, 3]);

    // 6. Wire-level assertions on the fulfillment mock.
    const calls = rig.fulfillment.calls;
    expect(calls.map((c) => c.method)).toEqual([
      "ReserveHolds",
      "ConfirmHolds",
      "IssueTickets",
    ]);
    expect(calls.map((c) => c.idempotencyKey)).toEqual([
      `reserve:${order.id}:1`,
      `confirm:${order.id}:2`,
      `issue:${order.id}:3`,
    ]);

    // 7. Payment mock saw exactly one createIntent.
    const createIntentCalls = rig.payment.calls.filter(
      (c) => c.path === "/v1/payment_intents" && c.method === "POST",
    );
    expect(createIntentCalls.length).toBe(1);
  });
});

if (!hasDb) {
  test.skip("order-reserved-happy skipped — set DATABASE_URL to enable", () => {});
}
