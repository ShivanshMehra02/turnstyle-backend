// membership.service tests:
//   1. addMembership happy + replay (idempotency, single enqueue)
//   2. revokeMembership with sole membership → triggers adminDisable
//   3. revokeMembership with multi-membership → no adminDisable
//
// All run against a real DB (RLS-aware) with the auth-gateway and
// queue swapped via setDeps().

import { randomUUID } from 'node:crypto';
import { User, Membership } from '@/models';
import { addMembership, revokeMembership } from '@/services/membership.service';
import { setDeps, resetDeps } from '@/services/deps';
import { dbAvailable, resetDb, seedTenant } from '../../helpers/db';

let canRun = false;
let TENANT_A = '';
let TENANT_B = '';

beforeAll(async () => {
  canRun = await dbAvailable();
  if (!canRun) return;
  await resetDb();
  TENANT_A = (await seedTenant('A')).tenant_id;
  TENANT_B = (await seedTenant('B')).tenant_id;
});

afterEach(() => resetDeps());

const ctx = (tenant: string, key: string) => ({
  tenant_id: tenant,
  actor_id: 'test',
  correlation_id: 'c',
  idempotency_key: key,
});

async function makeUser(tenantId: string): Promise<{ id: string; auth_id: string }> {
  const { withTenantTxn } = await import('@/db/session');
  return withTenantTxn(
    {
      tenant_id: tenantId,
      actor_id: 'mk',
      correlation_id: 'c',
      idempotency_key: 'mk',
    },
    async (txn) => {
      const u = await User.create(
        {
          tenant_id: tenantId,
          email: `m-${randomUUID()}@x.com`,
          name: 'M',
          auth_id: randomUUID(),
        },
        { transaction: txn },
      );
      return { id: u.id, auth_id: u.auth_id };
    },
  );
}

describe('membership.service.addMembership', () => {
  it('happy path → membership row created, sync enqueued once', async () => {
    if (!canRun) return;
    const enqueueCalls: any[] = [];
    setDeps({
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async (job: any) => {
          enqueueCalls.push(job);
        },
        buyerSync: async () => {},
      } as any,
    });

    const user = await makeUser(TENANT_A);
    const { membership, replayed } = await addMembership(
      ctx(TENANT_A, `k-${randomUUID()}`),
      { tenant_id: TENANT_A, user_id: user.id, roles: ['agent'] },
    );

    expect(replayed).toBe(false);
    expect(membership.tenant_id).toBe(TENANT_A);
    expect(membership.user_id).toBe(user.id);
    expect(enqueueCalls.length).toBe(1);
  });

  it('replay with same key returns replayed=true and does not double-enqueue', async () => {
    if (!canRun) return;
    const enqueueCalls: any[] = [];
    setDeps({
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async (job: any) => {
          enqueueCalls.push(job);
        },
        buyerSync: async () => {},
      } as any,
    });

    const user = await makeUser(TENANT_A);
    const key = `k-${randomUUID()}`;
    const a = await addMembership(ctx(TENANT_A, key), {
      tenant_id: TENANT_A,
      user_id: user.id,
      roles: ['agent'],
    });
    const b = await addMembership(ctx(TENANT_A, key), {
      tenant_id: TENANT_A,
      user_id: user.id,
      roles: ['agent'],
    });
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.membership.membership_id).toBe(a.membership.membership_id);
    expect(enqueueCalls.length).toBe(1);
  });
});

describe('membership.service.revokeMembership', () => {
  it('sole membership → adminDisable is called, no ticket', async () => {
    if (!canRun) return;
    const disableCalls: any[] = [];
    const tickets: any[] = [];
    setDeps({
      authGateway: {
        adminDisable: async (sub: string) => {
          disableCalls.push(sub);
          return {} as any;
        },
      } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async (a) => {
          tickets.push(a);
          return { ticket_id: 'x' };
        },
      },
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      } as any,
    });

    const user = await makeUser(TENANT_A);
    const added = await addMembership(ctx(TENANT_A, `k-${randomUUID()}`), {
      tenant_id: TENANT_A,
      user_id: user.id,
      roles: ['agent'],
    });

    const revoked = await revokeMembership(ctx(TENANT_A, `k-${randomUUID()}`), {
      membership_id: added.membership.membership_id,
      expected_version: added.membership.version,
    });
    expect(revoked.replayed).toBe(false);
    expect(revoked.membership.revoked).toBe(true);
    expect(disableCalls).toEqual([user.auth_id]);
    expect(tickets.length).toBe(0);
  });

  it('multi-membership → adminDisable is NOT called', async () => {
    if (!canRun) return;
    const disableCalls: any[] = [];
    setDeps({
      authGateway: {
        adminDisable: async (sub: string) => {
          disableCalls.push(sub);
          return {} as any;
        },
      } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async () => ({ ticket_id: 'x' }),
      },
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      } as any,
    });

    const user = await makeUser(TENANT_A);
    // First membership in TENANT_A.
    const a = await addMembership(ctx(TENANT_A, `k-${randomUUID()}`), {
      tenant_id: TENANT_A,
      user_id: user.id,
      roles: ['agent'],
    });
    // Second membership in TENANT_B (multi-tenant staff).
    await addMembership(ctx(TENANT_B, `k-${randomUUID()}`), {
      tenant_id: TENANT_B,
      user_id: user.id,
      roles: ['agent'],
    });

    // Revoke the TENANT_A membership; the user still has a live one in
    // TENANT_B, so adminDisable must NOT be called.
    await revokeMembership(ctx(TENANT_A, `k-${randomUUID()}`), {
      membership_id: a.membership.membership_id,
      expected_version: a.membership.version,
    });
    expect(disableCalls.length).toBe(0);

    // Verify the live count is exactly 1. Cross-tenant read — must go
    // through the owner escape hatch because memberships is
    // tenant-scoped and we'd need two app.tenant_id contexts to see
    // both rows under nucleus_services.
    const { withOwnerTxn } = await import('@/db/session');
    const liveCount = await withOwnerTxn((txn) =>
      Membership.count({
        where: { user_id: user.id, revoked_at: null as any },
        transaction: txn,
      }),
    );
    expect(liveCount).toBe(1);
  });
});
