import { Worker, type Job } from "bullmq";
import type IORedis from "ioredis";
import { eq, and, isNotNull } from "drizzle-orm";
import { QUEUE_NAMES } from "./queues";
import { withTenant } from "../db";
import { orders, eventReschedules } from "../db/schema";
import { logger } from "../lib/logging/logger";

export interface RescheduleFinalizeJobData {
  eventId: string;
  tenantId: string;
  rescheduleId: string;
}

export function startRescheduleFinalizeWorker(connection: IORedis): Worker {
  return new Worker(
    QUEUE_NAMES.RESCHEDULE_FINALIZE,
    async (job: Job<RescheduleFinalizeJobData>) => {
      const { eventId, tenantId, rescheduleId } = job.data;
      await withTenant({ tenantId }, async (tx) => {
        const [row] = await tx
          .select()
          .from(eventReschedules)
          .where(eq(eventReschedules.id, rescheduleId));
        if (!row || row.status !== "open") {
          logger.info({ rescheduleId }, "reschedule finalize: already processed or missing");
          return;
        }
        await tx
          .update(orders)
          .set({ reschedulePendingUntil: null })
          .where(
            and(
              eq(orders.eventId, eventId),
              eq(orders.status, "issued"),
              isNotNull(orders.reschedulePendingUntil),
            ),
          );
        await tx
          .update(eventReschedules)
          .set({ status: "finalized" })
          .where(eq(eventReschedules.id, rescheduleId));
        logger.info({ eventId, rescheduleId }, "reschedule finalize: pending window cleared");
      });
    },
    { connection },
  );
}
