// Drives the refundAndReleaseCompensator branch: ReserveHolds and
// ConfirmHolds succeed, payment succeeds, but IssueTickets fails with
// FAILED_PRECONDITION (the OK-OK-OK-FAIL trapdoor). The post-charge
// failure path must:
//
//   1. transition payment_succeeded -> failed_post_payment
//   2. call payment-gateway Refund (best-effort, retried by worker)
//   3. call fulfillment-core ReleaseHolds (best-effort)
//   4. file a MANUAL_REVIEW support ticket (best-effort; we have no
//      support mock yet, so the call throws and the compensator
//      logs+continues — that's the documented contract)
//
// The order MUST end in failed_post_payment, and the payment mock MUST
// observe a refund call. This is the integration test for the seeded
// "what if we charge them but never give them tickets" trap.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { sql } from "drizzle-orm";
import { withTenant, withOwner } from "../../src/db";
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

describe.if(hasDb)("order saga: post-charge issue failure", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    // Fulfillment FAILURE mock with selective overrides: Reserve and
    // Confirm succeed, IssueTickets returns FAILED_PRECONDITION. Release
    // (called by the compensator) also succeeds so we can verify the
    // call is observed. Payment success mock so the refund step exercises
    // the real REST path.
    rig = await buildSagaRig({
      fulfillment: {
        failure: {
          ReserveHolds: "ok",
          ConfirmHolds: "ok",
          IssueTickets: "failed-precondition",
          ReleaseHolds: "ok",
        },
      },
      payment: "success",
    });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("OK / OK / FAIL on IssueTickets → failed_post_payment + refund + release", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });
    const intent = await rig.saga.createPaymentIntent({
      tenantId: TENANT_A,
      orderId: order.id,
    });

    const inboxId = await withOwner(async (tx) => {
      const rows = (await tx.execute(sql`
        INSERT INTO payment_webhook_inbox
          (delivery_id, payment_intent_id, event_type, payload, signature)
        VALUES
          ('dlv-issue-fail', ${intent.intentId}, 'payment_intent.succeeded', '{}'::jsonb, 'sig')
        RETURNING id
      `)) as unknown as Array<{ id: string }>;
      return rows[0]!.id;
    });

    await rig.saga.applyPaymentWebhook(inboxId);

    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.FAILED_POST_PAYMENT);

    // Wire-level: confirm the OK-OK-FAIL sequence on fulfillment.
    const fmethods = rig.fulfillment.calls.map((c) => c.method);
    expect(fmethods).toContain("ReserveHolds");
    expect(fmethods).toContain("ConfirmHolds");
    expect(fmethods).toContain("IssueTickets");
    // The compensator's release call.
    expect(fmethods).toContain("ReleaseHolds");

    // Refund was issued via the payment success mock.
    const refundCalls = rig.payment.calls.filter(
      (c) => c.path === "/v1/refunds" && c.method === "POST",
    );
    expect(refundCalls.length).toBeGreaterThanOrEqual(1);
  });
});

if (!hasDb) {
  test.skip("order-fulfillment-issue-fails skipped — set DATABASE_URL to enable", () => {});
}
