// Failure path: payment-gateway declines the intent. The mock returns
// a 402 (declined card) which the saga maps to a terminal failure (4xx
// = no retry). The expected end state is:
//
//   - order in payment_failed
//   - fulfillment-core released the holds
//   - NO IssueTickets call observed
//
// The test exercises both the synchronous decline path (createPaymentIntent
// throws) and the asynchronous decline path (the gateway eventually
// posts a payment_intent.payment_failed webhook which routes through the
// releaseHoldsCompensator). The webhook path is what drives the order
// to its terminal state in production; the synchronous throw is the
// signal the buyer-facing HTTP handler returns to the client.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { sql } from "drizzle-orm";
import { withTenant, withOwner } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import { OrderState } from "../../src/sagas/states";
import { PaymentGatewayError } from "../../src/sagas/paymentGateway";
import {
  TENANT_A,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";
import { buildSagaRig, type SagaRig } from "../helpers/mockSaga";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

describe.if(hasDb)("order saga: payment declined", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({
      fulfillment: "success",
      payment: { failure: { createIntentMode: "decline-402" } },
    });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("declined intent + payment_intent.payment_failed webhook → payment_failed + holds released + no IssueTickets", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    // 1. Reserve holds via the success fulfillment mock.
    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });
    let row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.AWAITING_PAYMENT);

    // 2. createPaymentIntent throws because the failure mock returns 402.
    let thrown: PaymentGatewayError | null = null;
    try {
      await rig.saga.createPaymentIntent({
        tenantId: TENANT_A,
        orderId: order.id,
      });
    } catch (err) {
      thrown = err as PaymentGatewayError;
    }
    expect(thrown).not.toBeNull();
    expect(thrown).toBeInstanceOf(PaymentGatewayError);
    expect(thrown!.status).toBe(402);

    // The order is still in awaiting_payment because the failed
    // createIntent rolled back the (no-op) tx. The compensator runs
    // when the gateway eventually posts payment_intent.payment_failed.
    row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.AWAITING_PAYMENT);

    // 3. Stash an intent id so the inbox bootstrap lookup can resolve
    //    the tenant. (In prod the gateway would have given us one even
    //    on a declined intent — declines come back with 402 PLUS an
    //    intent id; the mock skips the body for brevity.)
    await withOwner(async (tx) => {
      await tx.execute(
        sql`UPDATE orders SET payment_intent_id = ${"pi_decline"} WHERE id = ${order.id}`,
      );
    });

    // 4. payment_intent.payment_failed webhook → releaseHoldsCompensator.
    const inboxId = await withOwner(async (tx) => {
      const rows = (await tx.execute(sql`
        INSERT INTO payment_webhook_inbox
          (delivery_id, payment_intent_id, event_type, payload, signature)
        VALUES
          ('dlv-failed', 'pi_decline', 'payment_intent.payment_failed', '{}'::jsonb, 'sig')
        RETURNING id
      `)) as unknown as Array<{ id: string }>;
      return rows[0]!.id;
    });
    await rig.saga.applyPaymentWebhook(inboxId);

    row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.PAYMENT_FAILED);

    // 5. Wire-level: ReserveHolds + ReleaseHolds, NO IssueTickets / Confirm.
    const methods = rig.fulfillment.calls.map((c) => c.method);
    expect(methods).toContain("ReserveHolds");
    expect(methods).toContain("ReleaseHolds");
    expect(methods).not.toContain("IssueTickets");
    expect(methods).not.toContain("ConfirmHolds");
  });
});

if (!hasDb) {
  test.skip("order-payment-failed skipped — set DATABASE_URL to enable", () => {});
}
