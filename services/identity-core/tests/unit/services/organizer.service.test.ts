// organizer.service.registerOrganizer unit tests.
//
// Tests the composition of tenant creation + user creation + password
// activation. Requires a real DB (same pattern as user.service.test.ts).

import { randomUUID } from 'node:crypto';
import { registerOrganizer } from '@/services/organizer.service';
import { setDeps, resetDeps } from '@/services/deps';
import { dbAvailable, resetDb, seedTenant } from '../../helpers/db';

let canRun = false;

beforeAll(async () => {
  canRun = await dbAvailable();
  if (!canRun) return;
  await resetDb();
});

afterEach(() => resetDeps());

const ctx = (email: string) => ({
  tenant_id: '',
  actor_id: 'test',
  correlation_id: randomUUID(),
  idempotency_key: `organizer-register:${email}`,
});

describe('organizer.service.registerOrganizer', () => {
  it('happy path — creates tenant + admin user', async () => {
    if (!canRun) return;
    const calls: any[] = [];
    setDeps({
      authGateway: {
        adminCreateUser: async (a: any) => { calls.push(a); },
        adminSetPassword: async () => {},
        adminPatchUser: async () => {},
      } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async () => ({ ticket_id: 'x' }),
      },
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      },
    });

    const email = `org-${randomUUID()}@example.test`;
    const result = await registerOrganizer(ctx(email), {
      email,
      password: 'test-pw',
      org_name: 'Test Org',
      display_name: 'Organizer',
    });

    expect(result.replayed).toBe(false);
    expect(result.tenantId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.email).toBe(email);
    // adminCreateUser should have been called for the staff user
    expect(calls.length).toBe(1);
    expect(calls[0].kind).toBe('staff');
  });

  it('idempotent replay with same email', async () => {
    if (!canRun) return;
    let createCalls = 0;
    setDeps({
      authGateway: {
        adminCreateUser: async () => { createCalls++; },
        adminSetPassword: async () => {},
        adminPatchUser: async () => {},
      } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async () => ({ ticket_id: 'x' }),
      },
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      },
    });

    const email = `org-replay-${randomUUID()}@example.test`;
    const a = await registerOrganizer(ctx(email), {
      email,
      password: 'pw1',
      org_name: 'Replay Org',
    });
    expect(a.replayed).toBe(false);

    const b = await registerOrganizer(ctx(email), {
      email,
      password: 'pw1',
      org_name: 'Replay Org',
    });
    expect(b.replayed).toBe(true);
    expect(b.tenantId).toBe(a.tenantId);
    expect(b.userId).toBe(a.userId);
    // Only one adminCreateUser call — replay skips it
    expect(createCalls).toBe(1);
  });

  it('rejects missing email', async () => {
    if (!canRun) return;
    await expect(
      registerOrganizer(ctx(''), {
        email: '',
        password: 'pw',
        org_name: 'X',
      }),
    ).rejects.toThrow(/email required/);
  });

  it('rejects missing password', async () => {
    if (!canRun) return;
    await expect(
      registerOrganizer(ctx('x@x.com'), {
        email: 'x@x.com',
        password: '',
        org_name: 'X',
      }),
    ).rejects.toThrow(/password required/);
  });

  it('rejects missing org_name', async () => {
    if (!canRun) return;
    await expect(
      registerOrganizer(ctx('x@x.com'), {
        email: 'x@x.com',
        password: 'pw',
        org_name: '',
      }),
    ).rejects.toThrow(/org_name required/);
  });
});
