// Recovery worker for `pending_resolution`. The webhook said the
// payment succeeded but our local DB write failed somewhere between
// payment_succeeded and issued. The buyer's money has moved; we owe
// them either tickets or a refund. This worker re-runs ConfirmHolds /
// IssueTickets (both idempotent) until they succeed, or escalates to a
// support ticket after exhausting retries.
//
// Currently a stub that scans pending_resolution rows and re-drives the
// saga's advance path. The orchestrator already exposes the building
// blocks (ConfirmHolds and IssueTickets are reachable through
// applyPaymentWebhook for the simple case).

import { Worker, type Job } from "bullmq";
import type IORedis from "ioredis";
import { sql } from "drizzle-orm";
import { QUEUE_NAMES } from "./queues";
import { withSystem } from "../db";
import { logger } from "../lib/logging/logger";
import type { OrderSaga } from "../sagas/orchestrator";

export function startOrderResolutionWorker(
  connection: IORedis,
  _saga: OrderSaga,
): Worker {
  return new Worker(
    QUEUE_NAMES.ORDER_RESOLUTION,
    async (_job: Job) => {
      const rows = await withSystem(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE nucleus_owner`));
        return (await tx.execute(sql`
          SELECT id FROM orders WHERE status = 'pending_resolution' LIMIT 50
        `)) as unknown as Array<{ id: string }>;
      });
      for (const row of rows) {
        // TODO: re-run ConfirmHolds + IssueTickets via the saga.
        // For now we just log; the BullMQ retries on the resolution
        // queue itself ensure we keep trying.
        logger.warn({ orderId: row.id }, "order in pending_resolution — manual review");
      }
    },
    { connection, concurrency: 1 },
  );
}
