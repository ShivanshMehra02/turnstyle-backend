// CreateTenant happy path: real Postgres, real BullMQ-equivalent (driven
// inline), 4 in-process gRPC mocks for the downstream sync chain, and an
// in-process HTTP mock for auth-gateway.
//
// Asserts:
//   - tenant row is created with status='pending', then flips to 'active'
//     after the worker drains the chain
//   - all 4 sync rows for v0 finish status='succeeded'
//   - the 4 mocks each receive exactly one SyncTenant call
//   - auth-gateway is NOT touched (CreateTenant alone does not provision
//     a credential — that's CreateUser's job)
//
// This is the new home for the old `tenant-flow.test.ts`. The mocks come
// from tests/mocks/ rather than the raw fake-sync-receiver helper so the
// post-bootstrap "no client class mocks; wire-level mocks only" rule is
// honored.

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
  // Stub the queue so the test drives the worker inline (no Redis).
  setDeps({
    enqueue: {
      tenantProvisioning: async () => {},
      membershipSync: async () => {},
      buyerSync: async () => {},
    } as any,
  });
});

afterEach(() => resetDeps());

describe('CreateTenant happy path (integration)', () => {
  it('CreateTenant → 4 mock receivers ack → tenant flips to active', async () => {
    if (!canRun) return;

    const { createTenant } = await import('@/services/tenant.service');
    const { runTenantProvisioningJob } = await import(
      '@/workers/sync/tenant-provisioning.worker'
    );
    const { Tenant, TenantSyncJob } = await import('@/models');

    const ctx = {
      tenant_id: '',
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: `k-${randomUUID()}`,
    };

    const supportBefore = support.calls.length;
    const boxOfficeBefore = boxOffice.calls.length;
    const fulfillmentBefore = fulfillment.calls.length;
    const scannerBefore = scanner.calls.length;
    const authGwBefore = authGw.calls.length;

    const { tenant } = await createTenant(ctx, {
      display_name: 'Integration Co',
      slug: `int-${randomUUID().slice(0, 8)}`,
    });
    expect(tenant.status).toBe('pending');

    await runTenantProvisioningJob({
      tenant_id: tenant.tenant_id,
      tenant_version: tenant.version,
      correlation_id: 'c',
    });

    const after = await Tenant.findByPk(tenant.tenant_id);
    expect(after!.status).toBe('active');

    const succeeded = await TenantSyncJob.count({
      where: { tenant_id: tenant.tenant_id, tenant_version: 0, status: 'succeeded' },
    });
    expect(succeeded).toBe(4);

    expect(support.calls.length - supportBefore).toBe(1);
    expect(boxOffice.calls.length - boxOfficeBefore).toBe(1);
    expect(fulfillment.calls.length - fulfillmentBefore).toBe(1);
    expect(scanner.calls.length - scannerBefore).toBe(1);
    expect(support.calls[supportBefore]!.method).toBe('SyncTenant');
    // CreateTenant alone never touches auth-gateway.
    expect(authGw.calls.length - authGwBefore).toBe(0);
  });
});
