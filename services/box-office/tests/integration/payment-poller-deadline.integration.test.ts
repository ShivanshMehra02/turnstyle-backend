// Payment-poller: 404-past-deadline vs. 404-inside-deadline. Exercises
// the fix that prevents the poller from spamming logs forever when an
// order carries a payment_intent_id the gateway has never heard of.
//
// Setup: seed an order via saga.submit so it lands in awaiting_payment
// with a real payment_deadline_at, then stash a bogus intent id so the
// payment-gateway success mock's GET /v1/payment_intents/:id returns
// 404. Move payment_deadline_at + updated_at to force the poller helper
// to pick the row up.
//
// Expected branches:
//   past deadline  → poller writes a synthetic
//                    payment_intent.payment_failed inbox row; draining
//                    it drives the order to payment_failed via the same
//                    path a real webhook would take.
//   inside deadline → poller logs-and-continues; no inbox row; order
//                     stays in awaiting_payment.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import { withTenant, withOwner, withSystem } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import { OrderState } from "../../src/sagas/states";
import { runPaymentPollTick } from "../../src/workers/payment-poller.worker";
import {
  TENANT_A,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";
import { buildSagaRig, type SagaRig } from "../helpers/mockSaga";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

// The poller's `enqueueSyntheticWebhook` helper writes a row into
// payment_webhook_inbox AND enqueues a BullMQ drain job. The inbox row
// is the durable artifact we care about here — we drive the saga by
// invoking applyPaymentWebhook directly, so the queue.add call only
// needs to record the inbox id for assertion.
interface EnqueuedJob {
  name: string;
  data: { inboxId: string };
}

function makeFakeQueue(): { queue: Queue; enqueued: EnqueuedJob[] } {
  const enqueued: EnqueuedJob[] = [];
  const queue = {
    add: async (name: string, data: { inboxId: string }) => {
      enqueued.push({ name, data });
      return { id: data.inboxId } as never;
    },
    close: async () => {},
  } as unknown as Queue;
  return { queue, enqueued };
}

describe.if(hasDb)("payment-poller deadline handling", () => {
  let rig: SagaRig;

  beforeEach(async () => {
    await resetTestState();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("404 past deadline → synthetic payment_failed inbox → order payment_failed", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );
    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });

    // Force the poller preconditions: bogus intent id (mock returns
    // 404), updated_at stale enough to clear the helper's 300s grace,
    // payment_deadline_at in the past.
    await withOwner(async (tx) => {
      await tx.execute(sql`
        UPDATE orders
           SET payment_intent_id = 'pi_poller_missing_past',
               payment_deadline_at = now() - interval '1 hour',
               updated_at = now() - interval '10 minutes'
         WHERE id = ${order.id}
      `);
    });

    const { queue, enqueued } = makeFakeQueue();

    // First tick: should write the synthetic inbox row.
    await runPaymentPollTick({
      paymentGateway: rig.deps.paymentGateway,
      paymentWebhookQueue: queue,
    });

    expect(enqueued.length).toBe(1);
    const inboxId = enqueued[0]!.data.inboxId;

    const inboxRow = await withSystem(async (tx) => {
      const rows = (await tx.execute(sql`
        SELECT id, event_type, payment_intent_id, processed_at
          FROM payment_webhook_inbox WHERE id = ${inboxId}
      `)) as unknown as Array<{
        id: string;
        event_type: string;
        payment_intent_id: string;
        processed_at: Date | null;
      }>;
      return rows[0];
    });
    expect(inboxRow).toBeDefined();
    expect(inboxRow!.event_type).toBe("payment_intent.payment_failed");
    expect(inboxRow!.payment_intent_id).toBe("pi_poller_missing_past");

    // Drain the inbox row — what the payment-webhook worker would do.
    await rig.saga.applyPaymentWebhook(inboxId);

    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.PAYMENT_FAILED);

    // ReleaseHolds observed (compensator path).
    const methods = rig.fulfillment.calls.map((c) => c.method);
    expect(methods).toContain("ReleaseHolds");

    // Second tick: order is no longer in awaiting_payment, so the
    // poller's guard-read skips it. No new inbox row.
    const preInboxCount = (await withSystem(async (tx) =>
      tx.execute(sql`SELECT COUNT(*)::int AS n FROM payment_webhook_inbox`),
    )) as unknown as Array<{ n: number }>;
    await runPaymentPollTick({
      paymentGateway: rig.deps.paymentGateway,
      paymentWebhookQueue: queue,
    });
    const postInboxCount = (await withSystem(async (tx) =>
      tx.execute(sql`SELECT COUNT(*)::int AS n FROM payment_webhook_inbox`),
    )) as unknown as Array<{ n: number }>;
    expect(postInboxCount[0]!.n).toBe(preInboxCount[0]!.n);
    expect(enqueued.length).toBe(1);
  });

  test("404 inside deadline → log-and-continue → no terminal transition", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );
    await rig.saga.submit({ tenantId: TENANT_A, orderId: order.id });

    // Bogus intent id, stale updated_at, but deadline still in the future.
    await withOwner(async (tx) => {
      await tx.execute(sql`
        UPDATE orders
           SET payment_intent_id = 'pi_poller_missing_fresh',
               payment_deadline_at = now() + interval '1 hour',
               updated_at = now() - interval '10 minutes'
         WHERE id = ${order.id}
      `);
    });

    const { queue, enqueued } = makeFakeQueue();

    await runPaymentPollTick({
      paymentGateway: rig.deps.paymentGateway,
      paymentWebhookQueue: queue,
    });

    // No synthetic inbox row was enqueued — the 404 was treated as
    // transient because the deadline hasn't passed.
    expect(enqueued.length).toBe(0);

    // Order unchanged.
    const row = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, order.id),
    );
    expect(row?.status).toBe(OrderState.AWAITING_PAYMENT);
  });
});

if (!hasDb) {
  test.skip("payment-poller-deadline skipped — set DATABASE_URL to enable", () => {});
}
