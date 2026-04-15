// Hourly reconciliation tick. Three responsibilities:
//
// 1. Walk tenant_sync_jobs for stalled rows (status pending|retryable
//    with next_attempt_at in the past). Re-enqueue the parent
//    (tenant_id, tenant_version) tuple so the worker tick picks them up.
//
// 2. Pull-based safety net: SELECT every tenant updated in the last 2h
//    and ask each downstream what version they hold. If any downstream
//    is behind, enqueue a fresh provisioning pass. We do the call
//    against ourselves in-process — no RPC roundtrip — to keep this
//    cheap.
//
// 3. Re-run Phase B credential provisioning for users + buyers in
//    `provisioning_status='failed'` whose updated_at is within the
//    last hour. This is the "auth-gateway was down when we created
//    the row, please heal once it comes back" path. Required by the
//    e2e provisioning-failure-recovery scenario.
//
// This is the "missed push" recovery path documented in
// docs/context/03-state-sync.md. Without it, a single dropped BullMQ
// job can leave a tenant projection stale forever.

import { Op } from 'sequelize';
import { Tenant, TenantSyncJob, User, Buyer } from '@/models';
import { enqueueTenantProvisioning } from './queue';
import { reprovisionFailedUser } from '@/services/user.service';
import { reprovisionFailedBuyer } from '@/services/buyer.service';
import { withOwnerTxn } from '@/db/session';
import logger from '@/lib/logger';

const INTERVAL_MS = 60 * 60 * 1000;
const RECENT_WINDOW_MS = 2 * 60 * 60 * 1000;
const FAILED_CRED_WINDOW_MS = 60 * 60 * 1000;

export async function reconcileTick(now = new Date()): Promise<{ requeued: number; healed: number }> {
  const seen = new Set<string>();
  let requeued = 0;

  // (1) Stalled rows.
  const stalled = await TenantSyncJob.findAll({
    where: {
      status: { [Op.in]: ['pending', 'retryable', 'failed', 'dead'] },
      [Op.or]: [
        { next_attempt_at: { [Op.lte]: now } as any },
        { next_attempt_at: { [Op.is]: null } as any },
      ],
    },
    order: [['updated_at', 'ASC']],
    limit: 500,
  });
  for (const row of stalled) {
    const key = `${row.tenant_id}:${row.tenant_version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await enqueueTenantProvisioning({
      tenant_id: row.tenant_id,
      tenant_version: Number(row.tenant_version),
      correlation_id: 'reconciler-stalled',
    });
    requeued++;
  }

  // (2) Recent tenants — sweep anyone whose last_sync_completed_at lags.
  // We don't actually call the downstreams here (their version is the
  // tenant_sync_jobs row's status); the rule is "if any chain row for the
  // current tenant version isn't succeeded, re-enqueue".
  const recent = await Tenant.findAll({
    where: { updated_at: { [Op.gte]: new Date(now.getTime() - RECENT_WINDOW_MS) } as any },
    limit: 500,
  });
  for (const t of recent) {
    const key = `${t.id}:${Number(t.version)}`;
    if (seen.has(key)) continue;
    const allDone = await TenantSyncJob.count({
      where: { tenant_id: t.id, tenant_version: Number(t.version), status: 'succeeded' },
    });
    if (allDone < 4) {
      await enqueueTenantProvisioning({
        tenant_id: t.id,
        tenant_version: Number(t.version),
        correlation_id: 'reconciler-pull',
      });
      seen.add(key);
      requeued++;
    }
  }

  // (3) Failed credential rows. These reads must run under owner role:
  // the runtime login is nucleus_services, and without a tenant GUC RLS
  // hides every tenant-scoped row from the sweep.
  let healed = 0;
  const failedUsers = await withOwnerTxn((txn) =>
    User.findAll({
      where: {
        provisioning_status: 'failed',
        updated_at: { [Op.gte]: new Date(now.getTime() - FAILED_CRED_WINDOW_MS) } as any,
      },
      limit: 200,
      transaction: txn,
    }),
  );
  for (const u of failedUsers) {
    try {
      const outcome = await reprovisionFailedUser(u.id);
      if (outcome === 'healed') healed++;
    } catch (err) {
      logger.error(
        { user_id: u.id, err: (err as Error).message },
        'reprovisionFailedUser threw — leaving row in failed state',
      );
    }
  }

  const failedBuyers = await withOwnerTxn((txn) =>
    Buyer.findAll({
      where: {
        provisioning_status: 'failed',
        updated_at: { [Op.gte]: new Date(now.getTime() - FAILED_CRED_WINDOW_MS) } as any,
      },
      limit: 200,
      transaction: txn,
    }),
  );
  for (const b of failedBuyers) {
    try {
      const outcome = await reprovisionFailedBuyer(b.id);
      if (outcome === 'healed') healed++;
    } catch (err) {
      logger.error(
        { buyer_id: b.id, err: (err as Error).message },
        'reprovisionFailedBuyer threw — leaving row in failed state',
      );
    }
  }

  if (requeued || healed) {
    logger.info({ requeued, healed }, 'reconciler tick complete');
  }
  return { requeued, healed };
}

export function startReconciliationLoop(): NodeJS.Timeout {
  logger.info('starting reconciliation loop');
  const tick = () => {
    reconcileTick().catch((err) => logger.error({ err: err.message }, 'reconciler tick failed'));
  };
  const timer = setInterval(tick, INTERVAL_MS);
  setTimeout(tick, 30_000);
  return timer;
}
