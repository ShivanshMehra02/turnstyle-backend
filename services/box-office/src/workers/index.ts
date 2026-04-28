// Boots all workers and the periodic schedules. The returned object is
// what index.ts holds onto for graceful shutdown.

import type IORedis from "ioredis";
import type { Queue } from "bullmq";
import { startPaymentWebhookWorker } from "./payment-webhook.worker";
import { startHoldExpiryWorker, scheduleHoldExpirySweep } from "./hold-expiry.worker";
import { startPaymentPollerWorker, schedulePaymentPoll } from "./payment-poller.worker";
import { startOrderResolutionWorker } from "./order-resolution.worker";
import { startEmailWorker } from "./email.worker";
import {
  startCrashRecoveryWorker,
  scheduleCrashRecoverySweep,
} from "./crash-recovery.worker";
import { startRescheduleNotifyWorker } from "./reschedule-notify.worker";
import { startRescheduleFinalizeWorker } from "./reschedule-finalize.worker";
import type { OrderSaga } from "../sagas/orchestrator";
import type { FulfillmentClientWrapper } from "../grpc/clients/fulfillment";
import type { SupportClientWrapper } from "../grpc/clients/support";
import type { PaymentGatewayClient } from "../sagas/paymentGateway";

export interface WorkerDeps {
  fulfillment: FulfillmentClientWrapper;
  support: SupportClientWrapper;
  paymentGateway: PaymentGatewayClient;
  paymentWebhookQueue: Queue;
}

export async function startWorkers(
  connection: IORedis,
  saga: OrderSaga,
  deps: WorkerDeps,
) {
  const workers = [
    startPaymentWebhookWorker(connection, saga),
    startHoldExpiryWorker(connection, saga, deps),
    startPaymentPollerWorker(connection, {
      paymentGateway: deps.paymentGateway,
      paymentWebhookQueue: deps.paymentWebhookQueue,
    }),
    startOrderResolutionWorker(connection, saga),
    startEmailWorker(connection),
    startCrashRecoveryWorker(connection, { saga }),
    startRescheduleNotifyWorker(connection),
    startRescheduleFinalizeWorker(connection),
  ];
  await scheduleHoldExpirySweep(connection);
  await schedulePaymentPoll(connection);
  await scheduleCrashRecoverySweep(connection);
  return workers;
}
