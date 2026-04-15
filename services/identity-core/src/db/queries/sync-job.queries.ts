import { Op, Transaction } from 'sequelize';
import { TenantSyncJob } from '@/models';
import type { SyncStatus } from '@/models/tenant-sync-job.model';

// The tenant provisioning chain is SEQUENTIAL and the order is LOCKED.
//
// Why sequential (not fan-out): if step N fails, every step < N has
// succeeded and every step > N hasn't been attempted. There is no
// "two downstreams diverged" state to debug.
//
// Why support-core is first: it is the dead-letter destination for
// every other downstream's failures. If box-office.SyncTenant fails and
// we need to file a TENANT_PROVISIONING_FAILURE ticket, support-core
// must already know about the tenant — otherwise ticket filing itself
// fails. Putting support-core first makes it the foundation.
//
// This ordering is intentionally NOT in the committed architecture docs
// (candidates should discover and reason about it in round 1). It IS
// documented in docs/architecture/STATE_SYNC.md for staff reference.
//
// Do not reorder without updating:
//   - tenant-provisioning.worker.ts (this is where the loop runs)
//   - docs/architecture/STATE_SYNC.md
//   - tests/e2e/scenarios/tenant-bootstrap.test.ts
export const SYNC_CHAIN: ReadonlyArray<string> = [
  'support-core',
  'box-office',
  'fulfillment-core',
  'scanner-ingest',
];

// fulfillment-core does not implement SyncVenue/SyncSection — it holds no
// venue projections and sources venue data from box-office at query time.
export const VENUE_SYNC_CHAIN: ReadonlyArray<string> = [
  'support-core',
  'box-office',
  'scanner-ingest',
];

export async function enqueueChainForTenant(
  tenantId: string,
  tenantVersion: number,
  txn: Transaction,
): Promise<TenantSyncJob[]> {
  const rows = SYNC_CHAIN.map((target, idx) => ({
    tenant_id: tenantId,
    tenant_version: tenantVersion,
    target_service: target,
    chain_position: idx,
    status: 'pending' as SyncStatus,
    attempt_count: 0,
  }));
  return TenantSyncJob.bulkCreate(rows, { transaction: txn, ignoreDuplicates: true });
}

export async function findJob(
  tenantId: string,
  tenantVersion: number,
  target: string,
  txn?: Transaction,
): Promise<TenantSyncJob | null> {
  return TenantSyncJob.findOne({
    where: { tenant_id: tenantId, tenant_version: tenantVersion, target_service: target },
    transaction: txn,
  });
}

export async function markJob(
  id: string,
  patch: Partial<{
    status: SyncStatus;
    attempt_count: number;
    last_error: string;
    succeeded_at: Date;
    next_attempt_at: Date;
    failure_ticket_id: string;
  }>,
  txn?: Transaction,
): Promise<void> {
  await TenantSyncJob.update(patch, { where: { id }, transaction: txn });
}

export async function findStalledJobs(
  cutoff: Date,
  limit = 100,
): Promise<TenantSyncJob[]> {
  return TenantSyncJob.findAll({
    where: {
      status: { [Op.in]: ['pending', 'failed'] },
      [Op.or]: [
        { next_attempt_at: { [Op.lte]: cutoff } as any },
        { next_attempt_at: { [Op.is]: null } as any },
      ],
    },
    order: [['updated_at', 'ASC']],
    limit,
  });
}

export async function allChainSucceeded(
  tenantId: string,
  tenantVersion: number,
): Promise<boolean> {
  const count = await TenantSyncJob.count({
    where: {
      tenant_id: tenantId,
      tenant_version: tenantVersion,
      status: 'succeeded',
    },
  });
  return count === SYNC_CHAIN.length;
}
