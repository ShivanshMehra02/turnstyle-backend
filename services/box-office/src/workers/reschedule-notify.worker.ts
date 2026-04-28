import { Worker, type Job } from "bullmq";
import type IORedis from "ioredis";
import { eq, and, isNotNull } from "drizzle-orm";
import { QUEUE_NAMES } from "./queues";
import { withTenant } from "../db";
import { orders } from "../db/schema";
import { logger } from "../lib/logging/logger";

export interface RescheduleNotifyJobData {
  eventId: string;
  tenantId: string;
  rescheduleId: string;
}

export function startRescheduleNotifyWorker(connection: IORedis): Worker {
  return new Worker(
    QUEUE_NAMES.RESCHEDULE_NOTIFY,
    async (job: Job<RescheduleNotifyJobData>) => {
      const { eventId, tenantId, rescheduleId } = job.data;
      await withTenant({ tenantId }, async (tx) => {
        const rows = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(
            and(
              eq(orders.eventId, eventId),
              eq(orders.status, "issued"),
              isNotNull(orders.reschedulePendingUntil),
            ),
          );
        for (const r of rows) {
          logger.info(
            { orderId: r.id, eventId, rescheduleId },
            "reschedule notify: would email ticket holder (no provider in dev)",
          );
        }
      });
    },
    { connection },
  );
}
