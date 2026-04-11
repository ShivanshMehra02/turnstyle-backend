// Submitting the same payment_webhook_inbox row to applyPaymentWebhook
// twice must drive exactly ONE state transition. The second call sees
// processed_at != null and no-ops. This is the row-level dedup path,
// distinct from the version-guard path covered by
// webhook-out-of-order.integration.test.ts.
//
// Carry-over from pass 2, rewired to use the wire-level mocks.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { sql } from "drizzle-orm";
import { eq } from "drizzle-orm";
import { withTenant, withOwner } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import { orderSagaEvents } from "../../src/db/schema";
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

describe.if(hasDb)("webhook idempotency (row-level)", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("same inbox row processed twice → one terminal transition", async () => {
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
        sql`UPDATE orders SET payment_intent_id = 'pi_dup' WHERE id = ${order.id}`,
      );
    });

    const inboxId = await withOwner(async (tx) => {
      const rows = (await tx.execute(sql`
        INSERT INTO payment_webhook_inbox
          (delivery_id, payment_intent_id, event_type, payload, signature)
        VALUES
          ('dlv-dup', 'pi_dup', 'payment_intent.succeeded', '{}'::jsonb, 'sig')
        RETURNING id
      `)) as unknown as Array<{ id: string }>;
      return rows[0]!.id;
    });

    await rig.saga.applyPaymentWebhook(inboxId);
    await rig.saga.applyPaymentWebhook(inboxId); // replay against the SAME row

    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.ISSUED);

    // The audit log shows exactly the three forward transitions for
    // this order — no double rows for the second applyPaymentWebhook.
    const events = await withTenant({ tenantId: TENANT_A }, (tx) =>
      tx.select().from(orderSagaEvents).where(eq(orderSagaEvents.orderId, order.id)),
    );
    expect(events.length).toBe(3);

    // Wire-level confirmation: ReserveHolds + ConfirmHolds + IssueTickets
    // each observed exactly once. The replay short-circuited BEFORE
    // re-issuing any RPC.
    const reserveCount = rig.fulfillment.calls.filter((c) => c.method === "ReserveHolds").length;
    const confirmCount = rig.fulfillment.calls.filter((c) => c.method === "ConfirmHolds").length;
    const issueCount = rig.fulfillment.calls.filter((c) => c.method === "IssueTickets").length;
    expect(reserveCount).toBe(1);
    expect(confirmCount).toBe(1);
    expect(issueCount).toBe(1);
  });
});

if (!hasDb) {
  test.skip("webhook-idempotency skipped — set DATABASE_URL to enable", () => {});
}
