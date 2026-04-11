// Stub email worker. Real implementation would render a ticket-issued
// email and hand it off to an SES/Mailgun provider. For the assessment
// scope we just log when an issued-order job comes in.

import { Worker, type Job } from "bullmq";
import type IORedis from "ioredis";
import { QUEUE_NAMES } from "./queues";
import { logger } from "../lib/logging/logger";

export function startEmailWorker(connection: IORedis): Worker {
  return new Worker(
    QUEUE_NAMES.EMAIL,
    async (job: Job<{ orderId: string }>) => {
      logger.info({ orderId: job.data.orderId }, "email worker: would send ticket email");
    },
    { connection, concurrency: 2 },
  );
}
