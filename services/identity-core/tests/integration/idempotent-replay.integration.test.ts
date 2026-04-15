// Handler-level idempotency replay. Calls CreateTenant twice with the
// same idempotency key against the real DB and the auth-gateway HTTP
// mock. Asserts:
//
//   - second call returns replayed=true (i.e. was_already_created)
//   - returned tenant_id is identical
//   - the auth-gateway HTTP mock observes ZERO calls (CreateTenant
//     does not call auth-gateway, so this is a sanity check that the
//     replay path doesn't accidentally re-run unrelated post-commit
//     work)
//   - tenant_sync_jobs has exactly 4 rows for v0 (no double-insert
//     on replay)
//
// This test is intentionally separate from the lower-level
// idempotency.test.ts: that one exercises runIdempotent's parser, this
// one verifies the handler honor the contract end to end.

import { randomUUID } from 'node:crypto';
import { dbAvailable, resetDb } from '../helpers/db';
import {
  startSupportCoreMockSuccess,
  startBoxOfficeMockSuccess,
  startFulfillmentCoreMockSuccess,
  startScannerIngestMockSuccess,
  startAuthGatewayMockSuccess,
  type SyncMock,
  type AuthGatewayMock,
} from '../mocks';
import { setDeps, resetDeps } from '@/services/deps';

let canRun = false;
let support: SyncMock;
let boxOffice: SyncMock;
let fulfillment: SyncMock;
let scanner: SyncMock;
let authGw: AuthGatewayMock;

beforeAll(async () => {
  canRun = await dbAvailable();
  if (!canRun) return;
  support = await startSupportCoreMockSuccess();
  boxOffice = await startBoxOfficeMockSuccess();
  fulfillment = await startFulfillmentCoreMockSuccess();
  scanner = await startScannerIngestMockSuccess();
  authGw = await startAuthGatewayMockSuccess();
});

afterAll(async () => {
  await Promise.all([
    support?.stop(),
    boxOffice?.stop(),
    fulfillment?.stop(),
    scanner?.stop(),
    authGw?.stop(),
  ]);
});

beforeEach(async () => {
  if (!canRun) return;
  await resetDb();
  setDeps({
    enqueue: {
      tenantProvisioning: async () => {},
      membershipSync: async () => {},
      buyerSync: async () => {},
    } as any,
  });
});

afterEach(() => resetDeps());

describe('CreateTenant — idempotent replay (integration)', () => {
  it('same key twice → replayed=true, no double work', async () => {
    if (!canRun) return;

    const { createTenant } = await import('@/services/tenant.service');
    const { TenantSyncJob } = await import('@/models');

    const key = `k-${randomUUID()}`;
    const input = {
      display_name: 'Replay Co',
      slug: `replay-${randomUUID().slice(0, 8)}`,
    };
    const ctx = (k: string) => ({
      tenant_id: '',
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: k,
    });

    const authGwBefore = authGw.calls.length;

    const a = await createTenant(ctx(key), input);
    const b = await createTenant(ctx(key), input);

    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.tenant.tenant_id).toBe(a.tenant.tenant_id);

    // 4 sync rows, not 8.
    const count = await TenantSyncJob.count({
      where: { tenant_id: a.tenant.tenant_id, tenant_version: 0 },
    });
    expect(count).toBe(4);

    // CreateTenant does not call auth-gateway. Replay must not change
    // that.
    expect(authGw.calls.length - authGwBefore).toBe(0);
  });

  it('same key with different body → ALREADY_EXISTS', async () => {
    if (!canRun) return;

    const { createTenant } = await import('@/services/tenant.service');

    const key = `k-${randomUUID()}`;
    const ctx = (k: string) => ({
      tenant_id: '',
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: k,
    });

    await createTenant(ctx(key), {
      display_name: 'Original Co',
      slug: `orig-${randomUUID().slice(0, 8)}`,
    });

    await expect(
      createTenant(ctx(key), {
        display_name: 'Different Co',
        slug: `diff-${randomUUID().slice(0, 8)}`,
      }),
    ).rejects.toThrow(/idempotency key .* reused with a different request body/);
  });
});

describe('CreateUser — idempotent replay (integration)', () => {
  it('same key twice → replayed=true, no double work', async () => {
    if (!canRun) return;

    const { createUser } = await import('@/services/user.service');
    const { seedTenant } = await import('../helpers/db');
    const { User } = await import('@/models');
    const { withOwnerTxn } = await import('@/db/session');

    const { tenant_id } = await seedTenant('User Replay Org');
    const key = `k-${randomUUID()}`;
    const input = { email: `u-${randomUUID().slice(0, 8)}@test.com`, display_name: 'Replay User' };
    const ctx = (k: string) => ({
      tenant_id,
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: k,
    });

    const a = await createUser(ctx(key), input);
    const b = await createUser(ctx(key), input);

    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.user.user_id).toBe(a.user.user_id);

    // Only one user row inserted.
    const count = await withOwnerTxn((txn) =>
      User.count({ where: { email: input.email }, transaction: txn }),
    );
    expect(count).toBe(1);
  });

  it('same key with different body → ALREADY_EXISTS', async () => {
    if (!canRun) return;

    const { createUser } = await import('@/services/user.service');
    const { seedTenant } = await import('../helpers/db');

    const { tenant_id } = await seedTenant('User Conflict Org');
    const key = `k-${randomUUID()}`;
    const ctx = (k: string) => ({
      tenant_id,
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: k,
    });

    await createUser(ctx(key), { email: `u1-${randomUUID().slice(0, 8)}@test.com`, display_name: 'A' });

    await expect(
      createUser(ctx(key), { email: `u2-${randomUUID().slice(0, 8)}@test.com`, display_name: 'B' }),
    ).rejects.toThrow(/idempotency key .* reused with a different request body/);
  });
});

describe('AddMembership — idempotent replay (integration)', () => {
  it('same key twice → replayed=true, no double work', async () => {
    if (!canRun) return;

    const { addMembership } = await import('@/services/membership.service');
    const { createUser } = await import('@/services/user.service');
    const { seedTenant } = await import('../helpers/db');
    const { Membership } = await import('@/models');
    const { withOwnerTxn } = await import('@/db/session');

    const { tenant_id } = await seedTenant('Mem Replay Org');
    const userKey = `k-user-${randomUUID()}`;
    const { user } = await createUser(
      { tenant_id, actor_id: 'test', correlation_id: 'c', idempotency_key: userKey },
      { email: `m-${randomUUID().slice(0, 8)}@test.com`, display_name: 'Mem User' },
    );

    // Create a SECOND tenant for cross-tenant membership.
    const { tenant_id: tenant2 } = await seedTenant('Mem Replay Org 2');
    const key = `k-${randomUUID()}`;
    const input = { tenant_id: tenant2, user_id: user.user_id, roles: ['agent'] };
    const ctx = (k: string) => ({
      tenant_id: tenant2,
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: k,
    });

    const a = await addMembership(ctx(key), input);
    const b = await addMembership(ctx(key), input);

    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.membership.membership_id).toBe(a.membership.membership_id);

    // Only the cross-tenant membership row + the auto-created home membership.
    const count = await withOwnerTxn((txn) =>
      Membership.count({
        where: { user_id: user.user_id, tenant_id: tenant2 },
        transaction: txn,
      }),
    );
    expect(count).toBe(1);
  });
});

describe('UpsertBuyer — idempotent replay (integration)', () => {
  it('same key twice → replayed=true, no double work', async () => {
    if (!canRun) return;

    const { upsertBuyer } = await import('@/services/buyer.service');
    const { Buyer } = await import('@/models');

    const key = `k-${randomUUID()}`;
    const email = `b-${randomUUID().slice(0, 8)}@test.com`;
    const input = { email, display_name: 'Replay Buyer' };
    const ctx = (k: string) => ({
      tenant_id: '',
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: k,
    });

    const a = await upsertBuyer(ctx(key), input);
    const b = await upsertBuyer(ctx(key), input);

    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.buyer.buyer_id).toBe(a.buyer.buyer_id);

    const count = await Buyer.count({ where: { email } });
    expect(count).toBe(1);
  });

  it('same key with different body → ALREADY_EXISTS', async () => {
    if (!canRun) return;

    const { upsertBuyer } = await import('@/services/buyer.service');

    const key = `k-${randomUUID()}`;
    const ctx = (k: string) => ({
      tenant_id: '',
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: k,
    });

    await upsertBuyer(ctx(key), { email: `b1-${randomUUID().slice(0, 8)}@test.com`, display_name: 'A' });

    await expect(
      upsertBuyer(ctx(key), { email: `b2-${randomUUID().slice(0, 8)}@test.com`, display_name: 'B' }),
    ).rejects.toThrow(/idempotency key .* reused with a different request body/);
  });
});
