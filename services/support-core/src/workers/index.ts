// Worker bootstrap. Single Redis connection shared by every BullMQ worker.
// Exported as start/stop pair so src/index.ts can wire graceful shutdown.
//
// Reconciliation against identity-core lives in identity-core itself per
// docs/context/03-state-sync.md — support-core is on the receive side and
// has no business pulling. Don't add a sync worker back here.
import IORedis from "ioredis";
import env from "../config/env";
import { logger } from "../lib/logging/logger";
import { startSlaWorker, type SlaWorkerHandle } from "./sla/sla-worker";
import { LoggingAlerter } from "../lib/alerter";

export interface WorkerHandles {
  redis: IORedis;
  sla: SlaWorkerHandle;
}

export function startWorkers(): WorkerHandles {
  // BullMQ requires maxRetriesPerRequest=null on the connection.
  const redis = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const sla = startSlaWorker(redis, { alerter: new LoggingAlerter() });
  logger.info("workers started");
  return { redis, sla };
}

export async function stopWorkers(h: WorkerHandles): Promise<void> {
  await Promise.allSettled([h.sla.close()]);
  await h.redis.quit();
  logger.info("workers stopped");
}
