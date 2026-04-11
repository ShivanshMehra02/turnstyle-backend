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
import { withSystem } from "../db";
import type { PaymentGatewayClient } from "../sagas/paymentGateway";
import { logger } from "../lib/logging/logger";

export interface PaymentPollerDeps {
  paymentGateway: PaymentGatewayClient;
}

export function startPaymentPollerWorker(
  connection: IORedis,
  deps: PaymentPollerDeps,
): Worker {
  return new Worker(
    QUEUE_NAMES.PAYMENT_POLLER,
    async (_job: Job) => {
      // Cross-tenant scan via the SECURITY DEFINER helper
      // auth.find_orders_awaiting_payment_poll (see
      // 004-helpers-and-grants/0005). The previous version of this
      // worker used `SET LOCAL ROLE nucleus_owner` to bypass RLS — that
      // is the round-1 candidate trap. The helper returns ONLY the
      // routing fields the worker needs; the actual saga step still
      // runs under a per-tenant withTenant tx.
      const rows = await withSystem(async (tx) => {
        return (await tx.execute(sql`
          SELECT order_id AS id, payment_intent_id
            FROM auth.find_orders_awaiting_payment_poll(50, 300)
        `)) as unknown as Array<{ id: string; payment_intent_id: string }>;
      });

      for (const row of rows) {
        try {
          const intent = await deps.paymentGateway.getIntent(row.payment_intent_id);
          if (intent.status === "succeeded" || intent.status === "failed") {
            // Reuse the inbox path so the saga has the same audit trail
            // it would have gotten from a real webhook delivery.
            await withSystem(async (tx) => {
              await tx.execute(sql`
                INSERT INTO payment_webhook_inbox
                  (delivery_id, payment_intent_id, event_type, payload, signature)
                VALUES
                  (${"poll:" + row.payment_intent_id + ":" + Date.now()},
                   ${row.payment_intent_id},
                   ${"payment_intent." + intent.status},
                   ${JSON.stringify({ data: { id: row.payment_intent_id } })}::jsonb,
                   ${"poller"})
                ON CONFLICT (delivery_id) DO NOTHING
              `);
            });
          }
        } catch (err) {
          logger.error({ orderId: row.id, err }, "payment poll failed");
        }
      }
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
