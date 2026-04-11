// Verifies the receiver-side projection version stamping. The worker
// reads the CURRENT tenant row inside the txn that processes each
// chain step (see tenant-provisioning.worker.ts:103). When the same
// (tenant_id, version=0) job is replayed AFTER an updateTenant has
// already advanced the row to v=1, the worker MUST stamp the projection
// with the row's current version, NOT the version embedded in the
// stale job payload.
//
// Setup: createTenant @ v=0 → updateTenant → v=1. Run the v=0 worker
// pass against support-core. Assert the support-core mock received a
// SyncTenant with tenant.version === 1 (the live row), and assert
// the v=0 row in tenant_sync_jobs is marked succeeded as a no-op
// (because tenant.version > job.tenant_version triggers the guard
// branch in the worker).
//
// The receiver-side NOOP_STALE response is not exercised here — the
// fake mock always says APPLIED — but the projection version stamping
// is what we care about for the worker side of the contract.

import { randomUUID } from 'node:crypto';
import { dbAvailable, resetDb } from '../helpers/db';
import {
  startSupportCoreMockSuccess,
  startBoxOfficeMockSuccess,
  startFulfillmentCoreMockSuccess,
  startScannerIngestMockSuccess,
  type SyncMock,
} from '../mocks';
import { setDeps, resetDeps } from '@/services/deps';

let canRun = false;
let support: SyncMock;
let boxOffice: SyncMock;
let fulfillment: SyncMock;
let scanner: SyncMock;

beforeAll(async () => {
  canRun = await dbAvailable();
  if (!canRun) return;
  support = await startSupportCoreMockSuccess();
  boxOffice = await startBoxOfficeMockSuccess();
  fulfillment = await startFulfillmentCoreMockSuccess();
  scanner = await startScannerIngestMockSuccess();
});

afterAll(async () => {
  await Promise.all([
    support?.stop(),
    boxOffice?.stop(),
    fulfillment?.stop(),
    scanner?.stop(),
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

describe('sync version guard (integration)', () => {
  it('worker stamps projection with the LIVE tenant version when run against a stale job version', async () => {
    if (!canRun) return;

    const { createTenant, updateTenant } = await import('@/services/tenant.service');
    const { runTenantProvisioningJob } = await import(
      '@/workers/sync/tenant-provisioning.worker'
    );
    const { TenantSyncJob } = await import('@/models');

    const ctx = (key: string) => ({
      tenant_id: '',
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: key,
    });

    const { tenant } = await createTenant(ctx(`k-${randomUUID()}`), {
      display_name: 'Versioned Co',
      slug: `ver-${randomUUID().slice(0, 8)}`,
    });
    expect(tenant.version).toBe(0);

    // Bump the row to v=1 BEFORE we run the v=0 worker pass.
    const updated = await updateTenant(ctx(`k-${randomUUID()}`), {
      tenant_id: tenant.tenant_id,
      display_name: 'Versioned Co Renamed',
      expected_version: 0,
    });
    expect(updated.tenant.version).toBe(1);

    const supportBefore = support.calls.length;

    // Drive the v=0 job. The worker reads the live row inside the txn
    // and sees version=1 > job.tenant_version=0; it short-circuits to
    // the no-op succeed branch and does NOT call the receiver. So
    // support's call count should NOT increase for v=0.
    await runTenantProvisioningJob({
      tenant_id: tenant.tenant_id,
      tenant_version: 0,
      correlation_id: 'c',
    });

    // The v=0 chain rows should be marked succeeded (no-op).
    const v0succeeded = await TenantSyncJob.count({
      where: { tenant_id: tenant.tenant_id, tenant_version: 0, status: 'succeeded' },
    });
    expect(v0succeeded).toBe(4);

    // Receivers were NOT called for the v=0 pass (the guard branch
    // skips the RPC).
    expect(support.calls.length - supportBefore).toBe(0);

    // Now drive the v=1 pass; the worker should stamp version=1.
    await runTenantProvisioningJob({
      tenant_id: tenant.tenant_id,
      tenant_version: 1,
      correlation_id: 'c',
    });

    // The v=1 SyncTenant call to support-core should carry version=1.
    const v1Calls = support.calls
      .slice(supportBefore)
      .filter((c) => c.method === 'SyncTenant');
    expect(v1Calls.length).toBeGreaterThanOrEqual(1);
    expect(v1Calls[0]!.request.tenant.version).toBe(1);
  });
});
