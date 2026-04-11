import { Op, Transaction } from 'sequelize';
import { TenantSyncJob } from '@/models';
import type { SyncStatus } from '@/models/tenant-sync-job.model';

export const SYNC_CHAIN: ReadonlyArray<string> = [
  'support-core',
  'box-office',
  'fulfillment-core',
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
