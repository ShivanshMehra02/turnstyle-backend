// RLS isolation against the `users` table — the corrected replacement
// for the broken Phase 2 unit/db/session.test.ts which queried the
// vendor-style `tenants` table (where nucleus_services sees ALL rows
// regardless of app.tenant_id).
//
// `users` is a tenant-scoped table (applyTenantPolicies, see
// src/lib/rls.js). When the session role is `nucleus_services`, the
// row visibility filter is `tenant_id = auth.get_tenant_id()`, which
// reads `app.tenant_id` from the GUC set by withTenantTxn.
//
// Asserts:
//   1. Two tenants seeded; one user inserted under each via withTenantTxn
//   2. Under withTenantTxn(ctx={tenant: A}), SELECT users → only A's user
//   3. Under withTenantTxn(ctx={tenant: B}), SELECT users → only B's user
//   4. Under withTenantTxn(ctx={}, allowEmptyTenant: true), SELECT users
//      → 0 rows (no GUC set, RLS predicate false)

import { randomUUID } from 'node:crypto';
import { dbAvailable, resetDb, seedTenant } from '../helpers/db';
import { setDeps, resetDeps } from '@/services/deps';

let canRun = false;

beforeAll(async () => {
  canRun = await dbAvailable();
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

describe('RLS isolation across tenants on users (integration)', () => {
  it('a tenant only sees its own user rows', async () => {
    if (!canRun) return;

    // Seed two tenants via the owner side-channel pool.
    const A = await seedTenant('A');
    const B = await seedTenant('B');

    const { withTenantTxn } = await import('@/db/session');
    const { User, Membership } = await import('@/models');

    const ctxA = {
      tenant_id: A.tenant_id,
      actor_id: 'test',
      correlation_id: 'c',
      idempotency_key: 'k',
    };
    const ctxB = { ...ctxA, tenant_id: B.tenant_id };

    // Insert one user per tenant under withTenantTxn (so the inserted
    // row carries the right tenant_id).
    const userA = await withTenantTxn(ctxA, async (txn) => {
      const u = await User.create(
        {
          tenant_id: A.tenant_id,
          email: `a-${randomUUID()}@x.com`,
          name: 'Alice',
          auth_id: randomUUID(),
        },
        { transaction: txn },
      );
      await Membership.create(
        { user_id: u.id, tenant_id: A.tenant_id, role: 'agent', version: 0 },
        { transaction: txn },
      );
      return u;
    });

    const userB = await withTenantTxn(ctxB, async (txn) => {
      const u = await User.create(
        {
          tenant_id: B.tenant_id,
          email: `b-${randomUUID()}@x.com`,
          name: 'Bob',
          auth_id: randomUUID(),
        },
        { transaction: txn },
      );
      await Membership.create(
        { user_id: u.id, tenant_id: B.tenant_id, role: 'agent', version: 0 },
        { transaction: txn },
      );
      return u;
    });

    // Read under tenant A's scope: only Alice visible.
    const visibleToA = await withTenantTxn(ctxA, async (txn) => {
      return User.findAll({ transaction: txn });
    });
    expect(visibleToA.map((u) => u.id).sort()).toEqual([userA.id]);

    // Read under tenant B's scope: only Bob visible.
    const visibleToB = await withTenantTxn(ctxB, async (txn) => {
      return User.findAll({ transaction: txn });
    });
    expect(visibleToB.map((u) => u.id).sort()).toEqual([userB.id]);

    // Read with NO app.tenant_id GUC set: zero rows. (Use the
    // allowEmptyTenant escape.)
    const visibleEmpty = await withTenantTxn(
      { ...ctxA, tenant_id: '' },
      async (txn) => User.findAll({ transaction: txn }),
      { allowEmptyTenant: true },
    );
    expect(visibleEmpty.length).toBe(0);
  });
});
