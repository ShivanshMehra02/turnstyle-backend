// Sweeps orders whose holds_expire_at has passed and that are still in
// awaiting_payment, then routes each to the cancel/release compensator.
//
// This is the safety net for the case where the buyer abandons checkout
// after the holds were reserved. Without it, holds would dangle inside
// fulfillment-core until its own TTL fires — but we want box-office to
// be the authority on order timing.
//
// The cross-tenant scan goes through the SECURITY DEFINER function
// auth.find_expired_holds (see 004-helpers-and-grants/0004) so the
// worker never runs as nucleus_owner. Once we have an (order_id,
// tenant_id) pair, the compensator opens a per-tenant tx like every
// other saga step.

import { Worker, Queue, type Job } from "bullmq";
import type IORedis from "ioredis";
import { sql } from "drizzle-orm";
import { QUEUE_NAMES } from "./queues";
import { withSystem } from "../db";
import type { OrderSaga } from "../sagas/orchestrator";
import { releaseHoldsCompensator } from "../sagas/compensators";
import type { FulfillmentClientWrapper } from "../grpc/clients/fulfillment";
import type { SupportClientWrapper } from "../grpc/clients/support";
import type { PaymentGatewayClient } from "../sagas/paymentGateway";
import { logger } from "../lib/logging/logger";

export interface HoldExpiryDeps {
  fulfillment: FulfillmentClientWrapper;
  support: SupportClientWrapper;
  paymentGateway: PaymentGatewayClient;
}

export function startHoldExpiryWorker(
  connection: IORedis,
  _saga: OrderSaga,
  deps: HoldExpiryDeps,
): Worker {
  return new Worker(
    QUEUE_NAMES.HOLD_EXPIRY,
    async (_job: Job) => {
      const rows = await withSystem(async (tx) => {
        return (await tx.execute(sql`
          SELECT order_id, tenant_id FROM auth.find_expired_holds(100)
        `)) as unknown as Array<{ order_id: string; tenant_id: string }>;
      });
      for (const row of rows) {
        try {
          await releaseHoldsCompensator(deps, {
            tenantId: row.tenant_id,
            orderId: row.order_id,
            reason: "hold_expired",
            actor: "worker:hold-expiry",
          });
        } catch (err) {
          logger.error(
            { orderId: row.order_id, err: (err as Error).message },
            "hold-expiry release failed",
          );
        }
      }
    },
    { connection, concurrency: 1 },
  );
}

// Schedules the periodic sweep. Run from index.ts at boot.
export async function scheduleHoldExpirySweep(connection: IORedis): Promise<void> {
  const q = new Queue(QUEUE_NAMES.HOLD_EXPIRY, { connection });
  await q.add(
    "sweep",
    {},
    { repeat: { every: 30_000 }, removeOnComplete: true, removeOnFail: 100 },
  );
}
