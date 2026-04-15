// Tenant provisioning worker. DB-driven: every tick reads the
// tenant_sync_jobs table for the next pending row in chain order, calls
// the matching downstream's SyncTenant RPC, and marks the row succeeded
// (or failed/dead).
//
// Why DB-driven and not job-payload driven: the job payload is just a
// hint that says "wake up and look at the table for tenant X". Two
// processes can race the wake-up; FOR UPDATE SKIP LOCKED makes sure only
// one of them claims a given row. A worker that crashes mid-call drops
// the row lock; the next tick (from BullMQ retry or the reconciler)
// picks it up.
//
// Order is locked: support-core -> box-office -> fulfillment-core ->
// scanner-ingest. Set in SYNC_CHAIN. support-core MUST be first because
// the failure-ticket destination has to know the tenant.

import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import sequelize from '@/db/sequelize';
import { TenantSyncJob, Tenant } from '@/models';
import { SYNC_CHAIN } from '@/db/queries/sync-job.queries';
import * as syncClient from '@/grpc/clients/sync.client';
import { markTenantActive } from '@/services/tenant.service';
import { getDeps } from '@/services/deps';
import logger from '@/lib/logger';
import type { TenantProvisioningJob } from '../queue';

const MAX_ATTEMPTS = 6;

export async function runTenantProvisioningJob(data: TenantProvisioningJob): Promise<void> {
  // Drain every chain position for the (tenant_id, tenant_version) tuple
  // in this single tick. We hold a row lock per step inside its own txn —
  // a crash between steps just means the next tick resumes from the next
  // pending row.
  //
  // The receiver-side version-guarded upsert (incoming.version > local
  // .version) is what makes this safe even if the same row is processed
  // twice across worker restarts.
  // Sequential chain: support-core -> box-office -> fulfillment-core ->
  // scanner-ingest. Order is locked — see SYNC_CHAIN definition in
  // sync-job.queries.ts for the full rationale.
  for (const target of SYNC_CHAIN) {
    const claimed = await claimAndProcess(data.tenant_id, data.tenant_version, target);
    if (!claimed) {
      // No work for this position (already succeeded or already locked
      // by a peer). Move on.
      continue;
    }
  }

  // If every chain position is succeeded for this version, flip the tenant
  // to ACTIVE.
  const remaining = await TenantSyncJob.count({
    where: {
      tenant_id: data.tenant_id,
      tenant_version: data.tenant_version,
    },
  });
  const succeeded = await TenantSyncJob.count({
    where: {
      tenant_id: data.tenant_id,
      tenant_version: data.tenant_version,
      status: 'succeeded',
    },
  });
  if (succeeded === remaining && remaining === SYNC_CHAIN.length) {
    await markTenantActive(data.tenant_id, data.tenant_version);
  }
}

async function claimAndProcess(
  tenantId: string,
  tenantVersion: number,
  target: string,
): Promise<boolean> {
  // Three-phase shape:
  //   phase 1 — claim the row + flip to in_progress, commit.
  //   phase 2 — do the RPC call outside any txn (can throw).
  //   phase 3 — write the result (succeeded | retryable | dead) in a
  //             fresh txn that commits BEFORE we re-throw for BullMQ.
  //
  // The single-txn shape we had before was subtly wrong: the catch
  // block wrote the 'retryable' UPDATE inside the txn and then threw,
  // which rolled back that very UPDATE. The row stayed at 'pending'
  // forever and the test caught it.
  //
  // SELECT ... FOR UPDATE SKIP LOCKED is the "exactly-one worker
  // grabs this row" pattern; SKIP LOCKED makes peers move on instead
  // of waiting. Once phase 1 commits, the row is status='in_progress'
  // and subsequent ticks won't re-claim it until phase 3 flips it
  // back to retryable/pending/etc.

  const claim = await sequelize.transaction(async (txn) => {
    await sequelize.query(`SET LOCAL ROLE nucleus_owner`, { transaction: txn });

    const rows: any[] = await sequelize.query(
      `
      SELECT id, attempt_count, status
      FROM tenant_sync_jobs
      WHERE tenant_id = $1
        AND tenant_version = $2
        AND target_service = $3
        AND status IN ('pending', 'retryable', 'failed', 'in_progress', 'dead')
      ORDER BY chain_position ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
      `,
      { bind: [tenantId, tenantVersion, target], transaction: txn, type: QueryTypes.SELECT },
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    // Reset attempt count when reclaiming a dead row (reconciler revival).
    const nextAttempt = row.status === 'dead' ? 1 : row.attempt_count + 1;

    await sequelize.query(
      `UPDATE tenant_sync_jobs SET status = 'in_progress', attempt_count = $1, updated_at = NOW() WHERE id = $2`,
      { bind: [nextAttempt, row.id], transaction: txn },
    );

    // Re-fetch the tenant inside this txn — guard-read against a newer
    // version that may have superseded what we were scheduled to push.
    const tenant = await Tenant.findByPk(tenantId, { transaction: txn });
    if (!tenant || Number(tenant.version) > tenantVersion) {
      // The row this job points at is no longer the latest. Mark it
      // succeeded as a no-op — a newer (tenant_id, version) row will
      // exist in tenant_sync_jobs and will get its own pass.
      await sequelize.query(
        `UPDATE tenant_sync_jobs SET status = 'succeeded', succeeded_at = NOW(), updated_at = NOW() WHERE id = $1`,
        { bind: [row.id], transaction: txn },
      );
      return { noop: true as const };
    }

    return {
      noop: false as const,
      rowId: row.id as string,
      attempt: nextAttempt as number,
      tenantSnapshot: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        status: tenant.status,
        version: Number(tenant.version),
        updated_at: tenant.get('updatedAt') as Date,
      },
    };
  });

  if (!claim) return false;
  if (claim.noop) return true;

  const { rowId, attempt, tenantSnapshot } = claim;

  const ctx = {
    tenant_id: tenantId,
    actor_id: 'system:identity-core',
    correlation_id: randomUUID(),
    idempotency_key: `sync_tenant:${tenantId}:v${tenantVersion}:${target}`,
  };

  // Phase 2: the RPC. Happens with NO open txn — a network failure
  // or a sync-chain error must not roll back the claim we just
  // committed.
  let rpcError: unknown = null;
  let ack: Awaited<ReturnType<typeof syncClient.syncTenant>> | null = null;
  try {
    ack = await syncClient.syncTenant(target, ctx, tenantSnapshot);
    if (ack.outcome !== 'APPLIED' && ack.outcome !== 'NOOP_STALE') {
      rpcError = new Error(`unexpected outcome ${ack.outcome} from ${target}`);
    }
  } catch (err) {
    rpcError = err;
  }

  // Phase 3a: success — mark succeeded and return.
  if (!rpcError) {
    await sequelize.transaction(async (txn) => {
      await sequelize.query(`SET LOCAL ROLE nucleus_owner`, { transaction: txn });
      await sequelize.query(
        `UPDATE tenant_sync_jobs SET status = 'succeeded', succeeded_at = NOW(), last_error = NULL, updated_at = NOW() WHERE id = $1`,
        { bind: [rowId], transaction: txn },
      );
    });
    return true;
  }

  // Phase 3b: failure. Flip to retryable or dead in a dedicated txn
  // that commits before we propagate the error to BullMQ.
  const message = rpcError instanceof Error ? rpcError.message : String(rpcError);
  const exhausted = attempt >= MAX_ATTEMPTS;
  const nextStatus = exhausted ? 'dead' : 'retryable';
  const nextAttemptAt = new Date(Date.now() + 5_000 * Math.pow(2, attempt - 1));

  if (exhausted) {
    logger.error(
      { tenant_id: tenantId, target, err: message },
      'sync chain dead, will file ticket post-commit',
    );
  } else {
    logger.warn(
      { tenant_id: tenantId, target, attempt, err: message },
      'sync chain attempt failed, will retry',
    );
  }

  await sequelize.transaction(async (txn) => {
    await sequelize.query(`SET LOCAL ROLE nucleus_owner`, { transaction: txn });
    await sequelize.query(
      `UPDATE tenant_sync_jobs SET status = $1, last_error = $2, next_attempt_at = $3, updated_at = NOW() WHERE id = $4`,
      { bind: [nextStatus, message, nextAttemptAt, rowId], transaction: txn },
    );
  });

  // Post-commit ticket filing for dead rows. Ticket filing is itself
  // a network call; if it fails we log and keep going — the dead row
  // is still discoverable, the ticket id is bookkeeping.
  if (exhausted) {
    const { supportTickets } = getDeps();
    try {
      const ticket = await supportTickets.fileTenantProvisioningFailure({
        tenant_id: tenantId,
        target_service: target,
        error: message,
      });
      await sequelize.transaction(async (txn) => {
        await sequelize.query(`SET LOCAL ROLE nucleus_owner`, { transaction: txn });
        await sequelize.query(
          `UPDATE tenant_sync_jobs SET failure_ticket_id = $1, updated_at = NOW() WHERE id = $2`,
          { bind: [ticket.ticket_id, rowId], transaction: txn },
        );
      });
    } catch (ticketErr) {
      logger.error(
        { err: (ticketErr as Error).message },
        'failed to file ticket for dead sync row — manual intervention needed',
      );
    }
  }

  // Re-throw so BullMQ records the failure and schedules a retry tick.
  throw rpcError;
}
