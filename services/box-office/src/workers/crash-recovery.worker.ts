// Crash-recovery worker. Periodically scans for orders that are stuck
// in a non-terminal saga state past a grace window and re-enters the
// saga via OrderSaga.resume(). The two states this worker watches are
//   - pending           (between createOrder and submit())
//   - payment_succeeded (between the webhook and advanceToIssued)
// because those are the only states that should never naturally persist
// for more than a few hundred milliseconds. The hold-expiry worker
// handles the awaiting_payment / abandoned-checkout case separately.
//
// Idempotency:
// Every forward step bumps last_saga_attempt by 1 and re-issues the
// outbound RPC with key {op}:{order_id}:{attempt_n+1}. fulfillment-core
// returns was_already_*=true on the duplicate, so a re-entry that
// happens AFTER the original RPC succeeded is a no-op at the wire level
// but still produces a fresh order_saga_events row — the audit trail
// shows the recovery attempt explicitly.
//
// RLS:
// The cross-tenant scan goes through the SECURITY DEFINER helper
// auth.find_stuck_orders (see 004-helpers-and-grants/0005). The worker
// never runs as nucleus_owner. Once we have an (order_id, tenant_id)
// pair, OrderSaga.resume opens a per-tenant tx like every other saga
// step.

import { Worker, Queue, type Job } from "bullmq";
import type IORedis from "ioredis";
import { sql } from "drizzle-orm";
import env from "@env";
import { QUEUE_NAMES } from "./queues";
import { withSystem } from "../db";
import type { OrderSaga } from "../sagas/orchestrator";
import { logger } from "../lib/logging/logger";

export interface CrashRecoveryDeps {
  saga: OrderSaga;
}

export interface CrashRecoveryConfig {
  // Minimum staleness before a row is considered stuck. Default 60s.
  // Integration tests pass 0 to force every row to qualify.
  graceSeconds?: number;
  // Cap on rows scanned per sweep. Defaults to 100.
  limit?: number;
}

export function startCrashRecoveryWorker(
  connection: IORedis,
  deps: CrashRecoveryDeps,
  config: CrashRecoveryConfig = {},
): Worker {
  const grace = config.graceSeconds ?? env.CRASH_RECOVERY_GRACE_SECONDS ?? 60;
  const limit = config.limit ?? 100;

  return new Worker(
    QUEUE_NAMES.CRASH_RECOVERY,
    async (_job: Job) => {
      // The helper is wrapped in a withSystem tx so the SECURITY DEFINER
      // call runs without a tenant GUC bound — the function bypasses RLS
      // for this one read and returns ONLY routing fields.
      const rows = await withSystem(async (tx) => {
        return (await tx.execute(sql`
          SELECT order_id, tenant_id, status, payment_intent_id, last_saga_attempt
            FROM auth.find_stuck_orders(${limit}, ${grace})
        `)) as unknown as Array<{
          order_id: string;
          tenant_id: string;
          status: string;
          payment_intent_id: string | null;
          last_saga_attempt: number;
        }>;
      });

      for (const row of rows) {
        try {
          await deps.saga.resume({
            tenantId: row.tenant_id,
            orderId: row.order_id,
          });
        } catch (err) {
          logger.error(
            {
              orderId: row.order_id,
              tenantId: row.tenant_id,
              status: row.status,
              err: (err as Error).message,
            },
            "crash-recovery resume failed",
          );
        }
      }
    },
    { connection, concurrency: 1 },
  );
}

// Schedules the periodic sweep. Run from index.ts at boot.
export async function scheduleCrashRecoverySweep(
  connection: IORedis,
): Promise<void> {
  const intervalMs = env.CRASH_RECOVERY_INTERVAL_MS ?? 30_000;
  const q = new Queue(QUEUE_NAMES.CRASH_RECOVERY, { connection });
  await q.add(
    "sweep",
    {},
    { repeat: { every: intervalMs }, removeOnComplete: true, removeOnFail: 100 },
  );
}
