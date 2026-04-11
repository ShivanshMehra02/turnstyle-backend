// Drains the payment-webhook inbox queue. The HTTP receiver enqueued an
// {inboxId} after persisting the row; this worker calls the saga's
// applyPaymentWebhook() which guards on order state and exits cleanly
// if the order has moved past where this webhook is meaningful.

import { Worker, type Job } from "bullmq";
import type IORedis from "ioredis";
import { QUEUE_NAMES } from "./queues";
import type { OrderSaga } from "../sagas/orchestrator";
import { logger } from "../lib/logging/logger";

export function startPaymentWebhookWorker(
  connection: IORedis,
  saga: OrderSaga,
): Worker {
  return new Worker(
    QUEUE_NAMES.PAYMENT_WEBHOOK,
    async (job: Job<{ inboxId: string }>) => {
      logger.info({ inboxId: job.data.inboxId }, "payment-webhook worker tick");
      await saga.applyPaymentWebhook(job.data.inboxId);
    },
    { connection, concurrency: 4 },
  );
}
