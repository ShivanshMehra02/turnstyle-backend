// User.provisioning_status state machine. Pure DB-state assertion that
// the legal transitions hold:
//
//   pending     → provisioned   (happy path; user.service.createUser)
//   pending     → failed        (commit-first failure)
//   failed      → provisioned   (reconciler heal)
//   provisioned → provisioned   (idempotent re-run)
//
// Illegal:
//   provisioned → pending       (downgrade is a bug)
//   provisioned → failed        (we never re-fail a provisioned row)
//
// We assert legal transitions by writing them and re-reading the row.
// Illegal transitions are not enforced at the DB layer (no CHECK
// constraint) — the rule is enforced in code by always going through
// `User.update({ provisioning_status })` from one of two specific
// branches in user.service. So this test is a specification rather
// than a constraint test: it documents the legal moves and pins them
// against the schema's column type so a typo (e.g. 'PROVISIONED')
// would surface immediately.
//
// Real DB only — RLS makes mocking this misleading.

import { randomUUID } from 'node:crypto';
import { dbAvailable, resetDb, seedTenant } from '../helpers/db';

let canRun = false;
let TENANT = '';

beforeAll(async () => {
  canRun = await dbAvailable();
  if (!canRun) return;
  await resetDb();
  const seeded = await seedTenant('SM');
  TENANT = seeded.tenant_id;
});

async function makeUser(): Promise<string> {
  const { withTenantTxn } = await import('@/db/session');
  const { User } = await import('@/models');
  return withTenantTxn(
    {
      tenant_id: TENANT,
      actor_id: 'sm',
      correlation_id: 'c',
      idempotency_key: 'k',
    },
    async (txn) => {
      const u = await User.create(
        {
          tenant_id: TENANT,
          email: `sm-${randomUUID()}@x.com`,
          name: 'SM',
          auth_id: randomUUID(),
        },
        { transaction: txn },
      );
      return u.id;
    },
  );
}

async function setStatus(id: string, status: 'pending' | 'provisioned' | 'failed', error?: string) {
  const { User } = await import('@/models');
  const { withTenantTxn } = await import('@/db/session');
  // Writes (and reads) against `users` need an app.tenant_id GUC set
  // or RLS filters the row out. withTenantTxn wraps the ctx init.
  await withTenantTxn(
    { tenant_id: TENANT, actor_id: 'sm', correlation_id: 'c', idempotency_key: 'k' },
    (txn) =>
      User.update(
        { provisioning_status: status, provisioning_error: error ?? null },
        { where: { id }, transaction: txn },
      ),
  );
}

async function readStatus(id: string): Promise<string> {
  const { User } = await import('@/models');
  const { withTenantTxn } = await import('@/db/session');
  const row = await withTenantTxn(
    { tenant_id: TENANT, actor_id: 'sm', correlation_id: 'c', idempotency_key: 'k' },
    (txn) => User.findByPk(id, { transaction: txn }),
  );
  return row!.provisioning_status;
}

describe('User.provisioning_status state machine', () => {
  it('pending → provisioned', async () => {
    if (!canRun) return;
    const id = await makeUser();
    expect(await readStatus(id)).toBe('pending');
    await setStatus(id, 'provisioned');
    expect(await readStatus(id)).toBe('provisioned');
  });

  it('pending → failed → provisioned (reconciler heal)', async () => {
    if (!canRun) return;
    const id = await makeUser();
    expect(await readStatus(id)).toBe('pending');
    await setStatus(id, 'failed', 'ECONNREFUSED');
    expect(await readStatus(id)).toBe('failed');
    await setStatus(id, 'provisioned');
    expect(await readStatus(id)).toBe('provisioned');
  });

  it('provisioned → provisioned (idempotent re-run)', async () => {
    if (!canRun) return;
    const id = await makeUser();
    await setStatus(id, 'provisioned');
    await setStatus(id, 'provisioned');
    expect(await readStatus(id)).toBe('provisioned');
  });

  it('default starting state is pending', async () => {
    if (!canRun) return;
    const id = await makeUser();
    expect(await readStatus(id)).toBe('pending');
  });
});
