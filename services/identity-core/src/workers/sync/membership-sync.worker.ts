// Membership sync worker. Pushes a single membership row through every
// chain receiver. Guard-read on each tick: re-fetches the row so a later
// revoke (which bumps version) lands the latest projection.
import { randomUUID } from 'node:crypto';
import { Membership } from '@/models';
import { withOwnerTxn } from '@/db/session';
import { SYNC_CHAIN } from '@/db/queries/sync-job.queries';
import * as syncClient from '@/grpc/clients/sync.client';
import logger from '@/lib/logger';
import type { MembershipSyncJob } from '../queue';

export async function runMembershipSyncJob(data: MembershipSyncJob): Promise<void> {
  const membership = await withOwnerTxn((txn) =>
    Membership.findByPk(data.membership_id, { transaction: txn }),
  );
  if (!membership) {
    logger.warn({ membership_id: data.membership_id }, 'membership disappeared, skipping');
    return;
  }
  const ctx = {
    tenant_id: membership.tenant_id,
    actor_id: 'system:identity-core',
    correlation_id: data.correlation_id || randomUUID(),
    idempotency_key: `sync-membership:${membership.id}:v${membership.version}`,
  };
  for (const target of SYNC_CHAIN) {
    const ack = await syncClient.syncMembership(target, ctx, {
      id: membership.id,
      tenant_id: membership.tenant_id,
      user_id: membership.user_id,
      role: membership.role,
      version: Number(membership.version),
      revoked: !!membership.revoked_at,
    });
    if (ack.outcome === 'PARENT_MISSING') {
      // Tenant projection hasn't landed on this receiver. Re-throw so
      // BullMQ retries with backoff; the tenant chain will eventually win.
      throw new Error(`PARENT_MISSING on ${target} for membership ${membership.id}`);
    }
  }
}
