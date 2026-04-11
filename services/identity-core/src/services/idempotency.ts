// Idempotency middleware. Reads + writes the `idempotency_keys` row INSIDE
// the same transaction as the mutating write. That co-location is the
// whole point of putting this in Postgres instead of Redis: a Redis cache
// cannot participate in the txn, so a crash between "wrote the row" and
// "wrote the cache" leaves you with a phantom replay key. Inside the txn,
// the cache write either lands with the data or rolls back with it.
//
// Format of `key` is "<op>:<entity_id>:<attempt_n>". The orchestrator
// generates these — see docs/context/02-order-saga.md and the box-office
// helper at services/box-office/src/lib/utils/idempotency.ts.

import { createHash } from 'node:crypto';
import { Transaction } from 'sequelize';
import { IdempotencyKey } from '@/models';
import { DomainError, ErrorCode } from '@/lib/errors';

export class IdempotencyConflict extends DomainError {
  constructor(key: string) {
    super(
      ErrorCode.ALREADY_EXISTS,
      `idempotency key ${key} reused with a different request body`,
    );
  }
}

function hashRequest(body: unknown): string {
  // Stable JSON: sort keys recursively so two structurally-equal bodies
  // produce the same hash regardless of insertion order.
  const canonical = JSON.stringify(body, Object.keys(body as any).sort());
  return createHash('sha256').update(canonical).digest('hex');
}

export interface IdemResult<T> {
  value: T;
  replayed: boolean;
}

// runIdempotent is the canonical "lookup or execute" wrapper used by every
// mutating service. It MUST be called inside a transaction so the lookup
// and the response insert happen atomically with the actual write.
export async function runIdempotent<T>(
  txn: Transaction,
  key: string,
  op: string,
  requestBody: unknown,
  fn: () => Promise<T>,
): Promise<IdemResult<T>> {
  if (!key) {
    // No key — caller opted out of idempotency. Just run the work. The
    // gRPC interceptor enforces non-empty keys for mutating RPCs, so this
    // path is only hit by internal callers (workers, reconciler).
    const value = await fn();
    return { value, replayed: false };
  }

  const requestHash = hashRequest(requestBody);

  // SELECT ... FOR UPDATE pins the row (or the gap) so two concurrent
  // replays don't both decide "miss" and double-execute.
  const existing = await IdempotencyKey.findOne({
    where: { key },
    transaction: txn,
    lock: txn.LOCK.UPDATE,
  });

  if (existing) {
    if (existing.request_hash !== requestHash) {
      throw new IdempotencyConflict(key);
    }
    return { value: existing.response_json as T, replayed: true };
  }

  const value = await fn();
  await IdempotencyKey.create(
    {
      key,
      op,
      request_hash: requestHash,
      response_json: value as any,
      created_at: new Date(),
    },
    { transaction: txn },
  );
  return { value, replayed: false };
}
