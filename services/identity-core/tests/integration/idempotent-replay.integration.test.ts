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
});
