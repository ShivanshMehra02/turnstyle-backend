// user.service.createUser commit-first behavior. Three cases:
//   1. happy path: stubbed AuthGatewayClient resolves; user row ends up
//      provisioning_status='provisioned' and no ticket is filed.
//   2. failure path: stubbed AuthGatewayClient throws AuthGatewayUnavailable;
//      the row STILL exists (commit-first), provisioning_status='failed',
//      provisioning_error is the message, and a ticket was filed.
//   3. replay path: same idempotency key skips Phase B entirely.
//
// All three require a real DB; the suite no-ops if Postgres isn't reachable.

import { randomUUID } from 'node:crypto';
import { User } from '@/models';
import { createUser } from '@/services/user.service';
import { setDeps, resetDeps } from '@/services/deps';
import { AuthGatewayUnavailable } from '@/clients/auth-gateway-client';
import { withTenantTxn } from '@/db/session';
import { dbAvailable, resetDb, seedTenant } from '../../helpers/db';

let canRun = false;
let TENANT = '';

beforeAll(async () => {
  canRun = await dbAvailable();
  if (!canRun) return;
  await resetDb();
  const seeded = await seedTenant('T');
  TENANT = seeded.tenant_id;
});

afterEach(() => resetDeps());

const ctx = (key: string) => ({
  tenant_id: TENANT,
  actor_id: 'test',
  correlation_id: 'c',
  idempotency_key: key,
});

describe('user.service.createUser commit-first', () => {
  it('happy path → provisioning_status=provisioned, no ticket filed', async () => {
    if (!canRun) return;
    const calls: any[] = [];
    const tickets: any[] = [];
    setDeps({
      authGateway: { adminCreateUser: async (a: any) => { calls.push(a); } } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async (a) => {
          tickets.push(a);
          return { ticket_id: 'x' };
        },
      },
    });

    const { user, replayed } = await createUser(ctx(`k-${randomUUID()}`), {
      email: `ok-${randomUUID()}@x.com`,
      display_name: 'OK',
    });
    expect(replayed).toBe(false);
    expect(calls.length).toBe(1);
    expect(tickets.length).toBe(0);

    // Bare User.findByPk on nucleus_services with no app.tenant_id
    // hits RLS and returns null. Wrap in withTenantTxn.
    const row = await withTenantTxn(ctx('readback'), (txn) =>
      User.findByPk(user.user_id, { transaction: txn }),
    );
    expect(row!.provisioning_status).toBe('provisioned');
    expect(row!.provisioning_error).toBeFalsy();
  });

  it('failure path → row exists with status=failed, ticket filed, no rollback', async () => {
    if (!canRun) return;
    const tickets: any[] = [];
    setDeps({
      authGateway: {
        adminCreateUser: async () => {
          throw new AuthGatewayUnavailable('connect ECONNREFUSED');
        },
      } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async (a) => {
          tickets.push(a);
          return { ticket_id: 'tix-1' };
        },
      },
    });

    const { user } = await createUser(ctx(`k-${randomUUID()}`), {
      email: `bad-${randomUUID()}@x.com`,
      display_name: 'BAD',
    });

    const row = await withTenantTxn(ctx('readback'), (txn) =>
      User.findByPk(user.user_id, { transaction: txn }),
    );
    expect(row).not.toBeNull();
    expect(row!.provisioning_status).toBe('failed');
    // AuthGatewayUnavailable.message is always 'auth-gateway unreachable'
    // regardless of the underlying cause.
    expect(row!.provisioning_error).toMatch(/auth-gateway unreachable/);
    expect(tickets.length).toBe(1);
    expect(tickets[0].user_id).toBe(user.user_id);
  });

  it('replay with same key skips Phase B', async () => {
    if (!canRun) return;
    let calls = 0;
    setDeps({
      authGateway: { adminCreateUser: async () => { calls++; } } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async () => ({ ticket_id: 'x' }),
      },
    });
    const key = `k-${randomUUID()}`;
    const input = { email: `rep-${randomUUID()}@x.com`, display_name: 'R' };
    const a = await createUser(ctx(key), input);
    const b = await createUser(ctx(key), input);
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.user.user_id).toBe(a.user.user_id);
    expect(calls).toBe(1);
  });
});
