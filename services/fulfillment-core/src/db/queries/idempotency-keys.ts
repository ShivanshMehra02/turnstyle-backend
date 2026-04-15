// Idempotency-key store. Every mutating RPC writes its full response
// here keyed on (tenant_id, key). Replays return the stored response
// verbatim plus IDEMPOTENT_REPLAY in the trailer.
//
// See backend/docs/architecture/IDEMPOTENCY.md.

import { Transaction } from "sequelize";
import { IdempotencyKey } from "../../models";

export async function lookup(
  tenantId: string,
  key: string,
  requestHash: string,
  tx: Transaction
): Promise<{ operation: string; response: object } | null> {
  const row = await IdempotencyKey.findOne({
    where: { tenant_id: tenantId, key },
    transaction: tx,
    lock: tx.LOCK.UPDATE,
  });
  if (!row) return null;

  // Same key but different request body → conflict
  if (row.request_hash && row.request_hash !== requestHash) {
    const err = Object.assign(
      new Error(
        `Idempotency key "${key}" already used with a different request body`
      ),
      { code: "ALREADY_EXISTS" }
    );
    throw err;
  }

  return { operation: row.operation, response: row.response };
}

export async function store(
  tenantId: string,
  key: string,
  operation: string,
  requestHash: string,
  response: object,
  tx: Transaction
): Promise<void> {
  await IdempotencyKey.create(
    { tenant_id: tenantId, key, operation, request_hash: requestHash, response },
    { transaction: tx }
  );
}
