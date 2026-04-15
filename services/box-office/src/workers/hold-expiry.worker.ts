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
import { withSystem, withTenant } from "../db";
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
      const TERMINAL_STATUSES = ['issued', 'released', 'cancelled', 'refunded', 'refund_failed'];
      for (const row of rows) {
        try {
          // Guard read: re-check the order's current state before acting.
          // If the buyer paid between the scan and now, skip the release.
          const order = await withTenant({ tenantId: row.tenant_id }, async (tx) => {
            const rows = await tx.execute(sql`
              SELECT status FROM orders WHERE id = ${row.order_id} FOR UPDATE
            `);
            return (rows as any)[0];
          });
          if (!order || TERMINAL_STATUSES.includes(order.status)) {
            logger.info(
              { orderId: row.order_id, status: order?.status ?? 'missing' },
              "hold-expiry: order no longer eligible, skipping",
            );
            continue;
          }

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
