// Single source of truth for BullMQ queue names + the shared ioredis
// connection. Workers and producers both import from here so a queue-
// name typo is a compile error rather than a silent miss.

import IORedis from "ioredis";
import { Queue } from "bullmq";
import env from "@env";

export const QUEUE_NAMES = {
  PAYMENT_WEBHOOK: "box-office.payment-webhook",
  HOLD_EXPIRY: "box-office.hold-expiry",
  PAYMENT_POLLER: "box-office.payment-poller",
  ORDER_RESOLUTION: "box-office.order-resolution",
  EMAIL: "box-office.email",
  CRASH_RECOVERY: "box-office.crash-recovery",
  RESCHEDULE_NOTIFY: "box-office.reschedule-notify",
  RESCHEDULE_FINALIZE: "box-office.reschedule-finalize",
} as const;

export function makeRedis(): IORedis {
  return new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
}

export function makeQueues(connection: IORedis) {
  return {
    paymentWebhook: new Queue(QUEUE_NAMES.PAYMENT_WEBHOOK, { connection }),
    holdExpiry: new Queue(QUEUE_NAMES.HOLD_EXPIRY, { connection }),
    paymentPoller: new Queue(QUEUE_NAMES.PAYMENT_POLLER, { connection }),
    orderResolution: new Queue(QUEUE_NAMES.ORDER_RESOLUTION, { connection }),
    email: new Queue(QUEUE_NAMES.EMAIL, { connection }),
    crashRecovery: new Queue(QUEUE_NAMES.CRASH_RECOVERY, { connection }),
    rescheduleNotify: new Queue(QUEUE_NAMES.RESCHEDULE_NOTIFY, { connection }),
    rescheduleFinalize: new Queue(QUEUE_NAMES.RESCHEDULE_FINALIZE, {
      connection,
    }),
  };
}

export type Queues = ReturnType<typeof makeQueues>;
