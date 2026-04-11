// Tenant + Buyer projection upserts for state-sync. Version-guarded:
// stale incoming versions are no-ops. See STATE_SYNC.md.

import { Transaction } from "sequelize";
import { Tenant, Buyer } from "../../models";

export type SyncOutcome = "APPLIED" | "NOOP_STALE";

export async function upsertTenantIfNewer(
  row: { id: string; name: string; status: string; version: number },
  tx: Transaction
): Promise<{ outcome: SyncOutcome; localVersion: number }> {
  const existing = await Tenant.findByPk(row.id, {
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  if (existing && Number(existing.version) >= row.version) {
    return { outcome: "NOOP_STALE", localVersion: Number(existing.version) };
  }
  if (!existing) {
    await Tenant.create(
      {
        id: row.id,
        name: row.name,
        status: row.status,
        version: row.version,
        synced_at: new Date(),
      },
      { transaction: tx }
    );
  } else {
    existing.name = row.name;
    existing.status = row.status;
    existing.version = row.version;
    existing.synced_at = new Date();
    await existing.save({ transaction: tx });
  }
  return { outcome: "APPLIED", localVersion: row.version };
}

export async function upsertBuyerIfNewer(
  row: {
    id: string;
    email: string;
    display_name?: string;
    auth_id: string;
    version: number;
  },
  tx: Transaction
): Promise<{ outcome: SyncOutcome; localVersion: number }> {
  const existing = await Buyer.findByPk(row.id, {
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  if (existing && Number(existing.version) >= row.version) {
    return { outcome: "NOOP_STALE", localVersion: Number(existing.version) };
  }
  if (!existing) {
    await Buyer.create(
      {
        id: row.id,
        email: row.email,
        display_name: row.display_name,
        auth_id: row.auth_id,
        version: row.version,
      },
      { transaction: tx }
    );
  } else {
    existing.email = row.email;
    existing.display_name = row.display_name;
    existing.auth_id = row.auth_id;
    existing.version = row.version;
    await existing.save({ transaction: tx });
  }
  return { outcome: "APPLIED", localVersion: row.version };
}
