// GA-tier branch of the happy-path saga. Same shape as
// order-reserved-happy.integration.test.ts but uses TIER_A_GA + the
// gaQuantity field on order_items so the orchestrator builds a HoldItem
// with `ga.quantity` instead of `seats.seat_ids`. The fulfillment mock
// asserts the wire shape it receives matches the GA branch of the
// HoldItem oneof.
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
  TIER_A_GA,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";
import { buildSagaRig, type SagaRig } from "../helpers/mockSaga";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

describe.if(hasDb)("order saga happy path (GA)", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("GA order drives to issued and the mock observes ga.quantity on the wire", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [
          {
            tierId: TIER_A_GA,
            quantity: 3,
            unitPriceCents: 5000,
            // GA branch: gaQuantity is what the orchestrator wires into
            // HoldItem.ga.quantity. quantity is the order_items count.
            gaQuantity: 3,
          },
        ],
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
          ('dlv-ga', ${intent.intentId}, 'payment_intent.succeeded', '{}'::jsonb, 'sig')
        RETURNING id
      `)) as unknown as Array<{ id: string }>;
      return rows[0]!.id;
    });
    await rig.saga.applyPaymentWebhook(inboxId);

    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.ISSUED);

    // Wire-level: the ReserveHolds call carried HoldItem.ga.quantity = 3.
    const reserveCall = rig.fulfillment.calls.find((c) => c.method === "ReserveHolds");
    expect(reserveCall).toBeDefined();
    const items = (reserveCall!.request as { items?: any[] }).items ?? [];
    expect(items.length).toBe(1);
    // proto-loader's oneof handling exposes the chosen branch as the
    // discriminator + the populated message. We check both: the
    // ga.quantity number is what fulfillment-core actually keys on.
    expect(items[0].ga?.quantity).toBe(3);
    expect(items[0].seats).toBeFalsy();
  });
});

if (!hasDb) {
  test.skip("order-ga-happy skipped — set DATABASE_URL to enable", () => {});
}
