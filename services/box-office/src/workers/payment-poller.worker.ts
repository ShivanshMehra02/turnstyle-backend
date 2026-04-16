// Fallback for missing webhook deliveries: scans payment_pending orders
// older than 5 minutes and asks payment-gateway directly for the intent
// status. If succeeded/failed, drives the saga forward via the same
// applyPaymentWebhook path (synthesizing an inbox row keeps the audit
// trail uniform).
//
// This is the "what if the gateway never sent us the webhook?" answer
// from the round-1 walkthrough.

import { Worker, Queue, type Job } from "bullmq";
import type IORedis from "ioredis";
import { sql } from "drizzle-orm";
import { QUEUE_NAMES } from "./queues";
import { withSystem, withTenant } from "../db";
import {
  PaymentGatewayError,
  type PaymentGatewayClient,
} from "../sagas/paymentGateway";
import { logger } from "../lib/logging/logger";

export interface PaymentPollerDeps {
  paymentGateway: PaymentGatewayClient;
  paymentWebhookQueue: Queue;
}

// Persist a synthesized webhook into the inbox and enqueue the drain
// job. Mirrors what the HTTP receiver does so a polled terminal-state
// intent goes through the exact same saga path as a real webhook.
async function enqueueSyntheticWebhook(
  queue: Queue,
  paymentIntentId: string,
  eventType: string,
): Promise<void> {
  const deliveryId = `poll:${paymentIntentId}:${Date.now()}`;
  const inboxRow = await withSystem(async (tx) => {
    const rows = (await tx.execute(sql`
      INSERT INTO payment_webhook_inbox
        (delivery_id, payment_intent_id, event_type, payload, signature)
      VALUES
        (${deliveryId},
         ${paymentIntentId},
         ${eventType},
         ${JSON.stringify({ data: { id: paymentIntentId } })}::jsonb,
         ${"poller"})
      ON CONFLICT (delivery_id) DO UPDATE SET delivery_id = EXCLUDED.delivery_id
      RETURNING id, processed_at
    `)) as unknown as Array<{ id: string; processed_at: Date | null }>;
    return rows[0]!;
  });
  if (inboxRow.processed_at) return;
  await queue.add(
    "process",
    { inboxId: inboxRow.id },
    { jobId: inboxRow.id, attempts: 5, backoff: { type: "exponential", delay: 1000 } },
  );
}

// Single poll tick, factored out so integration tests can drive one
// pass without booting a BullMQ worker. The BullMQ processor below is
// just a trivial wrapper around this.
export async function runPaymentPollTick(deps: PaymentPollerDeps): Promise<void> {
  // Cross-tenant scan via the SECURITY DEFINER helper
  // auth.find_orders_awaiting_payment_poll (see
  // 004-helpers-and-grants/0005). The previous version of this worker
  // used `SET LOCAL ROLE nucleus_owner` to bypass RLS — that is the
  // round-1 candidate trap. The helper returns ONLY the routing fields
  // the worker needs; the actual saga step still runs under a
  // per-tenant withTenant tx.
  const rows = await withSystem(async (tx) => {
    return (await tx.execute(sql`
      SELECT order_id AS id, tenant_id, payment_intent_id
        FROM auth.find_orders_awaiting_payment_poll(50, 300)
    `)) as unknown as Array<{ id: string; tenant_id: string; payment_intent_id: string }>;
  });

  for (const row of rows) {
    try {
      // Guard read: re-check the order's current status before the
      // (potentially expensive) intent lookup. If a webhook arrived
      // between the scan and now, the order may have already moved.
      // payment_deadline_at is read here so the catch branch below
      // can decide whether a 404 is a "gateway hiccup" (keep trying)
      // or a "this intent is never going to exist" (fail the order).
      const current = await withTenant({ tenantId: row.tenant_id }, async (tx) => {
        const rows = await tx.execute(sql`
          SELECT status, payment_deadline_at
            FROM orders WHERE id = ${row.id} FOR UPDATE
        `);
        return (rows as any)[0];
      });
      if (!current || current.status !== 'awaiting_payment') {
        logger.info({ orderId: row.id, status: current?.status }, "payment-poller: order moved, skip");
        continue;
      }

      const pastDeadline =
        current.payment_deadline_at != null
        && new Date(current.payment_deadline_at) < new Date();

      try {
        const intent = await deps.paymentGateway.getIntent(row.payment_intent_id);
        if (intent.status === "succeeded" || intent.status === "failed") {
          await enqueueSyntheticWebhook(
            deps.paymentWebhookQueue,
            row.payment_intent_id,
            "payment_intent." + intent.status,
          );
        }
      } catch (err) {
        // A 404 past the deadline means the intent genuinely does
        // not exist on the gateway side (abandoned by the hosted
        // page, or a stale/mis-seeded id). Drive the order to
        // payment_failed via the same inbox path a real
        // payment_intent.payment_failed webhook would take — the
        // compensator releases holds. Inside the deadline we assume
        // transient and keep polling.
        if (
          err instanceof PaymentGatewayError
          && err.status === 404
          && pastDeadline
        ) {
          logger.warn(
            { orderId: row.id, intentId: row.payment_intent_id },
            "payment-poller: intent missing past deadline, failing order",
          );
          await enqueueSyntheticWebhook(
            deps.paymentWebhookQueue,
            row.payment_intent_id,
            "payment_intent.payment_failed",
          );
          continue;
        }
        throw err;
      }
    } catch (err) {
      logger.error({ orderId: row.id, err }, "payment poll failed");
    }
  }
}

export function startPaymentPollerWorker(
  connection: IORedis,
  deps: PaymentPollerDeps,
): Worker {
  return new Worker(
    QUEUE_NAMES.PAYMENT_POLLER,
    async (_job: Job) => {
      await runPaymentPollTick(deps);
    },
    { connection, concurrency: 1 },
  );
}

export async function schedulePaymentPoll(connection: IORedis): Promise<void> {
  const q = new Queue(QUEUE_NAMES.PAYMENT_POLLER, { connection });
  await q.add(
    "poll",
    {},
    { repeat: { every: 60_000 }, removeOnComplete: true, removeOnFail: 100 },
  );
}
