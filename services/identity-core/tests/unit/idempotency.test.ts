// runIdempotent behavioral tests against a real Postgres. The whole point
// of moving idempotency from Redis → DB is the in-txn guarantee, so a mock
// would defeat the purpose. If DB env vars aren't set, the suite no-ops.
//
// The connection runs as nucleus_services (matching the prod container).
// Setup/teardown goes through the owner side-channel in tests/helpers/db.

import sequelize from '@/db/sequelize';
import { runIdempotent, IdempotencyConflict } from '@/services/idempotency';
import { IdempotencyKey } from '@/models';
import { dbAvailable, resetDb } from '../helpers/db';

let canRun = false;

beforeAll(async () => {
  canRun = await dbAvailable();
  if (canRun) await resetDb();
});

describe('runIdempotent', () => {
  const uniq = () => `test:op:${Math.random().toString(36).slice(2)}`;

  it('miss → executes fn and stores response', async () => {
    if (!canRun) return pending('postgres unavailable');
    const key = uniq();
    const result = await sequelize.transaction(async (txn) => {
      return runIdempotent(txn, key, 'test:op', { a: 1 }, async () => ({ ok: 'first' }));
    });
    expect(result.replayed).toBe(false);
    expect(result.value).toEqual({ ok: 'first' });

    const row = await IdempotencyKey.findOne({ where: { key } });
    expect(row).not.toBeNull();
    expect(row!.response_json).toEqual({ ok: 'first' });
  });

  it('hit + same body → replays without re-running fn', async () => {
    if (!canRun) return pending('postgres unavailable');
    const key = uniq();
    const body = { a: 1, b: 'two' };
    let calls = 0;
    const fn = async () => {
      calls++;
      return { n: calls };
    };
    await sequelize.transaction(async (txn) => {
      return runIdempotent(txn, key, 'test:op', body, fn);
    });
    const second = await sequelize.transaction(async (txn) => {
      // Re-order keys to confirm canonicalization works.
      return runIdempotent(txn, key, 'test:op', { b: 'two', a: 1 }, fn);
    });
    expect(calls).toBe(1);
    expect(second.replayed).toBe(true);
    expect(second.value).toEqual({ n: 1 });
  });

  it('hit + different body → throws IdempotencyConflict', async () => {
    if (!canRun) return pending('postgres unavailable');
    const key = uniq();
    await sequelize.transaction(async (txn) => {
      return runIdempotent(txn, key, 'test:op', { a: 1 }, async () => ({ ok: true }));
    });
    await expect(
      sequelize.transaction(async (txn) => {
        return runIdempotent(txn, key, 'test:op', { a: 2 }, async () => ({ ok: true }));
      }),
    ).rejects.toBeInstanceOf(IdempotencyConflict);
  });

  it('rolls back the idempotency row when fn throws', async () => {
    if (!canRun) return pending('postgres unavailable');
    const key = uniq();
    await expect(
      sequelize.transaction(async (txn) => {
        return runIdempotent(txn, key, 'test:op', { a: 1 }, async () => {
          throw new Error('boom');
        });
      }),
    ).rejects.toThrow('boom');
    const row = await IdempotencyKey.findOne({ where: { key } });
    expect(row).toBeNull();
  });
});

function pending(_msg: string) {
  // Jest has no native pending; just no-op so the suite passes when DB is absent.
}
