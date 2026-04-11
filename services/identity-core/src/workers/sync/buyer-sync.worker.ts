// Buyer sync worker. Buyers are platform-global so we don't pass a tenant
// id in ctx — receivers that store buyers (box-office, fulfillment-core)
// treat the row as ungated.
import { randomUUID } from 'node:crypto';
import { Buyer } from '@/models';
import { withOwnerTxn } from '@/db/session';
import { SYNC_CHAIN } from '@/db/queries/sync-job.queries';
import * as syncClient from '@/grpc/clients/sync.client';
import logger from '@/lib/logger';
import type { BuyerSyncJob } from '../queue';

export async function runBuyerSyncJob(data: BuyerSyncJob): Promise<void> {
  const buyer = await withOwnerTxn((txn) => Buyer.findByPk(data.buyer_id, { transaction: txn }));
  if (!buyer) {
    logger.warn({ buyer_id: data.buyer_id }, 'buyer disappeared, skipping');
    return;
  }
  const ctx = {
    tenant_id: '',
    actor_id: 'system:identity-core',
    correlation_id: data.correlation_id || randomUUID(),
    idempotency_key: `sync-buyer:${buyer.id}:v${buyer.version}`,
  };
  for (const target of SYNC_CHAIN) {
    await syncClient.syncBuyer(target, ctx, {
      id: buyer.id,
      email: buyer.email,
      display_name: buyer.display_name ?? '',
      auth_id: buyer.auth_id,
      version: Number(buyer.version),
    });
  }
}
