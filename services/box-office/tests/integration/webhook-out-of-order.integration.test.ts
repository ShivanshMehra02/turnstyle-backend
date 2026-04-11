// Webhook out-of-order absorption. The version guard on
// orders.webhook_processed_seq must reject any inbox row whose
// provider_seq is less than or equal to the order's current value.
//
// Scenario: payment-gateway dispatches two webhooks for the same
// intent. The fresher one (provider_seq=2) arrives first and drives
// the saga; the stale one (provider_seq=1) arrives second and must be
// absorbed without re-applying the transition. The order's terminal
// state must be reached exactly once.
//
// We drive applyPaymentWebhook directly (not through the HTTP receiver
// + BullMQ worker) for the same reason as the other integration tests:
// the path under test is the orchestrator's version-guard, not the
// webhook plumbing. The HMAC + receiver path is covered by
// tests/unit/webhook-hmac.test.ts plus the e2e suite.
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

async function insertInbox(
  intentId: string,
  providerSeq: number | null,
  deliveryId: string,
): Promise<string> {
  return withOwner(async (tx) => {
    const rows = (await tx.execute(sql`
      INSERT INTO payment_webhook_inbox
        (delivery_id, payment_intent_id, event_type, payload, signature, provider_seq)
      VALUES
        (${deliveryId}, ${intentId}, 'payment_intent.succeeded', '{}'::jsonb, 'sig', ${providerSeq})
      RETURNING id
    `)) as unknown as Array<{ id: string }>;
    return rows[0]!.id;
  });
}

describe.if(hasDb)("webhook out-of-order absorption", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("provider_seq=2 then provider_seq=1: stale one absorbed, no double transition", async () => {
    // 1. Get the order to awaiting_payment with an intent id stashed.
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );
    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });
    await withOwner(async (tx) => {
      await tx.execute(
        sql`UPDATE orders SET payment_intent_id = 'pi_oo' WHERE id = ${order.id}`,
      );
    });

    // 2. Fresher webhook first (provider_seq=2). Drives the saga to
    //    issued and bumps webhook_processed_seq to 2.
    const inbox2 = await insertInbox("pi_oo", 2, "dlv-oo-2");
    await rig.saga.applyPaymentWebhook(inbox2);

    let row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.ISSUED);

    // 3. Stale webhook second (provider_seq=1). Must be absorbed
    //    without re-transitioning. Because the order is now terminal
    //    (issued), the orchestrator's terminal-state guard short-
    //    circuits BEFORE the version guard runs. We assert the
    //    terminal-state branch here. The version guard's pure absorb
    //    path is exercised separately by inserting a stale inbox row
    //    against an order that is still mid-saga.
    const issueCallsBefore = rig.fulfillment.calls.filter(
      (c) => c.method === "IssueTickets",
    ).length;
    const inbox1 = await insertInbox("pi_oo", 1, "dlv-oo-1");
    await rig.saga.applyPaymentWebhook(inbox1);

    row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.ISSUED);

    // No additional IssueTickets call — the second webhook was a no-op.
    const issueCallsAfter = rig.fulfillment.calls.filter(
      (c) => c.method === "IssueTickets",
    ).length;
    expect(issueCallsAfter).toBe(issueCallsBefore);

    // The stale inbox row is marked processed.
    const inboxState = (await withOwner((tx) =>
      tx.execute(sql`SELECT processed_at FROM payment_webhook_inbox WHERE id = ${inbox1}`),
    )) as unknown as Array<{ processed_at: Date | null }>;
    expect(inboxState[0]?.processed_at).not.toBeNull();
  });

  test("version guard absorbs stale provider_seq while order is still mid-saga", async () => {
    // This test pins the orchestrator's version-guard branch
    // (tryAdvanceWebhookSeq returning false) by setting up an order
    // whose webhook_processed_seq has already advanced PAST a stale
    // inbox row, while the order itself is still in awaiting_payment.
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );
    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });
    await withOwner(async (tx) => {
      await tx.execute(sql`
        UPDATE orders
           SET payment_intent_id = 'pi_oo_b',
               webhook_processed_seq = 5
         WHERE id = ${order.id}
      `);
    });

    const fulfillCallsBefore = rig.fulfillment.calls.length;
    const inboxId = await insertInbox("pi_oo_b", 3, "dlv-oo-stale");
    await rig.saga.applyPaymentWebhook(inboxId);

    // Order is still awaiting_payment (no transition fired).
    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.AWAITING_PAYMENT);
    // No fulfillment calls fired beyond the original ReserveHolds.
    expect(rig.fulfillment.calls.length).toBe(fulfillCallsBefore);
    // Inbox row marked processed.
    const inboxState = (await withOwner((tx) =>
      tx.execute(
        sql`SELECT processed_at FROM payment_webhook_inbox WHERE id = ${inboxId}`,
      ),
    )) as unknown as Array<{ processed_at: Date | null }>;
    expect(inboxState[0]?.processed_at).not.toBeNull();
  });
});

if (!hasDb) {
  test.skip("webhook-out-of-order skipped — set DATABASE_URL to enable", () => {});
}
