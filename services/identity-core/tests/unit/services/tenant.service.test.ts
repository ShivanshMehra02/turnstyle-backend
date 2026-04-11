// tenant.service tests against a real DB. Validates:
//   - createTenant inserts the tenant row + 4 chain jobs
//   - updateTenant bumps version and enqueues 4 NEW chain jobs (so a v0→v1
//     cycle leaves 8 rows total — the bookkeeping fix from the plan)
//   - suspendTenant flips status='suspended'
//   - replays don't double-insert sync jobs
//
// The Redis enqueue is stubbed via setDeps() — no jest.mock — see Step 4
// of the post-bootstrap plan.

import { randomUUID } from 'node:crypto';
import sequelize from '@/db/sequelize';
import { createTenant, updateTenant, suspendTenant } from '@/services/tenant.service';
import { setDeps, resetDeps } from '@/services/deps';
import { dbAvailable, resetDb } from '../../helpers/db';

let canRun = false;
const enqueueCalls: any[] = [];

beforeAll(async () => {
  canRun = await dbAvailable();
});

beforeEach(async () => {
  if (canRun) await resetDb();
  enqueueCalls.length = 0;
  setDeps({
    enqueue: {
      tenantProvisioning: async (job: any) => {
        enqueueCalls.push(job);
      },
      membershipSync: async () => {},
      buyerSync: async () => {},
    } as any,
  });
});

afterEach(() => resetDeps());

const ctx = (key: string) => ({
  tenant_id: '',
  actor_id: 'test',
  correlation_id: 'c',
  idempotency_key: key,
});

async function countSyncJobs(tenantId: string): Promise<number> {
  const [rows] = await sequelize.query(
    `SELECT count(*)::int AS c FROM tenant_sync_jobs WHERE tenant_id = $1`,
    { bind: [tenantId] },
  );
  return (rows[0] as any).c;
}

describe('tenant.service', () => {
  it('createTenant inserts row + 4 chain jobs', async () => {
    if (!canRun) return;
    const { tenant, replayed } = await createTenant(ctx(`k-${randomUUID()}`), {
      display_name: 'Acme',
      slug: `acme-${randomUUID().slice(0, 8)}`,
    });
    expect(replayed).toBe(false);
    expect(tenant.status).toBe('pending');
    expect(tenant.version).toBe(0);
    expect(await countSyncJobs(tenant.tenant_id)).toBe(4);
  });

  it('updateTenant bumps version → v0+v1 cycle leaves 8 sync jobs', async () => {
    if (!canRun) return;
    const created = await createTenant(ctx(`k-${randomUUID()}`), {
      display_name: 'Beta',
      slug: `beta-${randomUUID().slice(0, 8)}`,
    });
    const updated = await updateTenant(ctx(`k-${randomUUID()}`), {
      tenant_id: created.tenant.tenant_id,
      display_name: 'Beta Renamed',
      expected_version: 0,
    });
    expect(updated.tenant.version).toBe(1);
    expect(updated.tenant.display_name).toBe('Beta Renamed');
    expect(await countSyncJobs(created.tenant.tenant_id)).toBe(8);
  });

  it('suspendTenant flips status to suspended', async () => {
    if (!canRun) return;
    const created = await createTenant(ctx(`k-${randomUUID()}`), {
      display_name: 'Gamma',
      slug: `gamma-${randomUUID().slice(0, 8)}`,
    });
    const suspended = await suspendTenant(ctx(`k-${randomUUID()}`), {
      tenant_id: created.tenant.tenant_id,
      reason: 'nonpay',
      expected_version: 0,
    });
    expect(suspended.tenant.status).toBe('suspended');
    expect(suspended.tenant.version).toBe(1);
  });

  it('replay with same idempotency key returns replayed=true and does not double-insert jobs', async () => {
    if (!canRun) return;
    const key = `k-${randomUUID()}`;
    const input = { display_name: 'Delta', slug: `delta-${randomUUID().slice(0, 8)}` };
    const a = await createTenant(ctx(key), input);
    const b = await createTenant(ctx(key), input);
    expect(b.replayed).toBe(true);
    expect(b.tenant.tenant_id).toBe(a.tenant.tenant_id);
    expect(await countSyncJobs(a.tenant.tenant_id)).toBe(4);
  });
});
