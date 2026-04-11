// BullMQ queues. Both queues share a single ioredis connection.
//
// `webhook-delivery` is the outbound webhook worker; `pending-resolve` is
// the delayed-resolution worker for slow_success / pending_then_resolve.
//
// The connection + queues are lazy singletons so `closeQueues()` (used
// in test afterAll hooks) can reset them between test files in the same
// bun-test process. Without this, the first file to close the singleton
// would tear it down for every subsequent file.
import { Queue, type JobsOptions } from "bullmq";
import IORedis from "ioredis";
import env from "@env";

let connectionInstance: IORedis | null = null;
let webhookQueueInstance: Queue<{ deliveryId: string }> | null = null;
let pendingResolveQueueInstance: Queue<{
  intentId: string;
  terminalStatus: "succeeded" | "failed";
}> | null = null;

const defaultJobOptions: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 1000 },
  removeOnComplete: 1000,
  removeOnFail: 5000,
};

export function getConnection(): IORedis {
  if (!connectionInstance) {
    connectionInstance = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
    });
  }
  return connectionInstance;
}

export function getWebhookQueue(): Queue<{ deliveryId: string }> {
  if (!webhookQueueInstance) {
    webhookQueueInstance = new Queue<{ deliveryId: string }>(
      "webhook-delivery",
      { connection: getConnection(), defaultJobOptions },
    );
  }
  return webhookQueueInstance;
}

export function getPendingResolveQueue(): Queue<{
  intentId: string;
  terminalStatus: "succeeded" | "failed";
}> {
  if (!pendingResolveQueueInstance) {
    pendingResolveQueueInstance = new Queue<{
      intentId: string;
      terminalStatus: "succeeded" | "failed";
    }>("pending-resolve", {
      connection: getConnection(),
      defaultJobOptions: { attempts: 3 },
    });
  }
  return pendingResolveQueueInstance;
}

export async function enqueueWebhook(
  deliveryId: string,
  opts?: { delayMs?: number },
): Promise<void> {
  await getWebhookQueue().add(
    "deliver",
    { deliveryId },
    { delay: opts?.delayMs ?? 0 },
  );
}

export async function enqueuePendingResolve(
  intentId: string,
  terminalStatus: "succeeded" | "failed",
  delayMs: number,
): Promise<void> {
  await getPendingResolveQueue().add(
    "resolve",
    { intentId, terminalStatus },
    { delay: delayMs },
  );
}

/**
 * Close every shared BullMQ resource and reset the singletons. Used by
 * test afterAll hooks; the next call to enqueueWebhook (etc.) lazily
 * recreates the connection so a different test file in the same process
 * gets a working pipeline.
 *
 * `obliterate` wipes every job key (waiting, active, delayed, scheduled
 * retries, completed, failed) before close. Without that, retry jobs
 * scheduled by an earlier failure-mode test (e.g. webhook-box-office-down's
 * 5-attempt backoff chain) survive into the next test file and the next
 * worker picks them up against the wrong mock URL.
 */
export async function closeQueues(): Promise<void> {
  if (webhookQueueInstance) {
    try {
      await webhookQueueInstance.obliterate({ force: true });
    } catch {
      // best-effort: a worker might be mid-job, that's fine
    }
    await webhookQueueInstance.close();
    webhookQueueInstance = null;
  }
  if (pendingResolveQueueInstance) {
    try {
      await pendingResolveQueueInstance.obliterate({ force: true });
    } catch {
      // best-effort
    }
    await pendingResolveQueueInstance.close();
    pendingResolveQueueInstance = null;
  }
  if (connectionInstance) {
    await connectionInstance.quit();
    connectionInstance = null;
  }
}
