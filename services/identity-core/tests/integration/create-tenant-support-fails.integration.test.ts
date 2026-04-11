// CreateTenant where the support-core mock returns UNAVAILABLE for
// every Sync* call. Asserts the failure path:
//
//   - tenant row IS committed (commit-first rollback rule)
//   - the worker drives one chain attempt and the support-core row
//     ends up status='retryable' (1 attempt, max=6, so not yet 'dead')
//   - downstream chain rows for box-office et al. stay 'pending' —
//     the chain stops at the first failure for this tick
//   - tenant.status remains 'pending' (we never marked active)
//
// Then we flip the support-core mock to success behavior, run the
// worker again, and assert all 4 rows succeed and tenant flips to
// active. This proves the recovery path actually heals through the
// reconciler-style retry tick.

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
  // Start support in failure mode; everything else in success.
  support = await startSupportCoreMockSuccess();
  support.setBehavior('failure');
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
    // Stub support-tickets so the dead-row ticket flow has somewhere to
    // land. (We won't hit it on a single attempt, but the deps must be
    // set so the worker doesn't crash.)
    supportTickets: {
      fileTenantProvisioningFailure: async () => ({ ticket_id: 'stub' }),
    },
  });
});

afterEach(() => resetDeps());

describe('CreateTenant — support-core fails (integration)', () => {
  it('first tick fails, row commits as retryable; recovery tick heals', async () => {
    if (!canRun) return;

    // Reset support to failure each test (afterAll only runs once).
    support.setBehavior('failure');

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
    const { tenant } = await createTenant(ctx, {
      display_name: 'Failures Co',
      slug: `fail-${randomUUID().slice(0, 8)}`,
    });

    // Tenant row IS committed (commit-first), status pending.
    const initial = await Tenant.findByPk(tenant.tenant_id);
    expect(initial).not.toBeNull();
    expect(initial!.status).toBe('pending');

    // First tick — support fails. The worker re-throws, so we expect
    // the call to throw.
    await expect(
      runTenantProvisioningJob({
        tenant_id: tenant.tenant_id,
        tenant_version: tenant.version,
        correlation_id: 'c',
      }),
    ).rejects.toBeDefined();

    const supportRow = await TenantSyncJob.findOne({
      where: {
        tenant_id: tenant.tenant_id,
        tenant_version: 0,
        target_service: 'support-core',
      },
    });
    expect(supportRow).not.toBeNull();
    expect(supportRow!.status).toBe('retryable');
    expect(Number(supportRow!.attempt_count)).toBe(1);

    // Downstream chain hasn't been attempted — should still be pending.
    const downstream = await TenantSyncJob.findAll({
      where: {
        tenant_id: tenant.tenant_id,
        tenant_version: 0,
        target_service: ['box-office', 'fulfillment-core', 'scanner-ingest'],
      },
    });
    for (const row of downstream) {
      expect(row.status).toBe('pending');
    }

    // Tenant still pending.
    const stillPending = await Tenant.findByPk(tenant.tenant_id);
    expect(stillPending!.status).toBe('pending');

    // Recovery: flip support to success, re-run the worker.
    support.setBehavior('success');
    await runTenantProvisioningJob({
      tenant_id: tenant.tenant_id,
      tenant_version: tenant.version,
      correlation_id: 'c',
    });

    const succeeded = await TenantSyncJob.count({
      where: { tenant_id: tenant.tenant_id, tenant_version: 0, status: 'succeeded' },
    });
    expect(succeeded).toBe(4);

    const after = await Tenant.findByPk(tenant.tenant_id);
    expect(after!.status).toBe('active');
  });
});
