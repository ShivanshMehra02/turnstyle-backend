// Forces fulfillment.IssueTickets to return fewer tickets than expected
// and asserts the partial-issue compensator runs:
//
//   1. order ends in pending_resolution (not issued, not failed_post_payment)
//   2. RevokeTickets was called against the issued subset
//   3. support-core received a MANUAL_REVIEW ticket
//
// How we drive partial: the order has quantity=2, and we flip the
// success fulfillment mock's `forcePartialIssue` knob before firing
// the webhook. IssueTickets then emits 1 ticket (one fewer than was
// reserved). The orchestrator's expectedCount is 2, resp.tickets.length
// is 1, so the orchestrator throws SagaTransitionError("partial issue")
// and routes to revokeAndFileSupportCompensator. This is the carry-over
// from pass-2 rewired against the wire-level mocks (no helpers/fakes.ts).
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

describe.if(hasDb)("partial-issue compensator", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    // Both mocks success: payment success drives the webhook to
    // payment_succeeded, fulfillment success returns 1 ticket for an
    // order that asked for 2 → orchestrator detects partial issue.
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("partial issue (1 of 2 tickets) → pending_resolution + revoke + support ticket", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 2, unitPriceCents: 10000 }],
      }),
    );

    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });
    const intent = await rig.saga.createPaymentIntent({
      tenantId: TENANT_A,
      orderId: order.id,
    });

    // Flip the success-mock knob so the upcoming IssueTickets call
    // returns one fewer ticket than was reserved, triggering the
    // partial-issue branch. Reach through `fulfillmentSuccess` (the
    // strongly-typed pointer) instead of `fulfillment`, which is the
    // union of success | failure and doesn't expose this knob.
    rig.fulfillmentSuccess!.forcePartialIssue = true;

    const inboxId = await withOwner(async (tx) => {
      const rows = (await tx.execute(sql`
        INSERT INTO payment_webhook_inbox
          (delivery_id, payment_intent_id, event_type, payload, signature)
        VALUES
          ('dlv-partial', ${intent.intentId}, 'payment_intent.succeeded', '{}'::jsonb, 'sig')
        RETURNING id
      `)) as unknown as Array<{ id: string }>;
      return rows[0]!.id;
    });

    await rig.saga.applyPaymentWebhook(inboxId);

    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.PENDING_RESOLUTION);

    // Wire-level: IssueTickets ran (returning 1), RevokeTickets ran on
    // the issued subset.
    const methods = rig.fulfillment.calls.map((c) => c.method);
    expect(methods).toContain("IssueTickets");
    expect(methods).toContain("RevokeTickets");

    // Support-core received a MANUAL_REVIEW ticket on the
    // partial_issue path.
    expect(rig.support.filed.length).toBe(1);
    const ticket = rig.support.filed[0]!;
    expect(ticket.category).toBe("MANUAL_REVIEW");
    expect(ticket.priority).toBe("HIGH");
    expect(ticket.subjectRef).toBe(`order:${order.id}`);
  });
});

if (!hasDb) {
  test.skip("partial-issue-failure skipped — set DATABASE_URL to enable", () => {});
}
