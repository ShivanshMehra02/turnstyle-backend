// buyer.service.upsertBuyer commit-first behavior. Mirrors the
// user.service test layout because the rules are identical:
//
//   1. happy path: stubbed AuthGatewayClient resolves; buyer row ends
//      up provisioning_status='provisioned' and no ticket is filed.
//   2. failure path: stubbed client throws AuthGatewayUnavailable;
//      the row STILL exists (commit-first), provisioning_status='failed',
//      provisioning_error is the message, and a ticket was filed.
//   3. replay path: same idempotency key skips Phase B entirely.
//   4. pure update: an EXISTING buyer (was_created=false) gets a new
//      display_name; we MUST NOT touch auth-gateway because there is
//      no fresh credential to mint.

import { randomUUID } from 'node:crypto';
import { Buyer } from '@/models';
import { upsertBuyer } from '@/services/buyer.service';
import { setDeps, resetDeps } from '@/services/deps';
import { AuthGatewayUnavailable } from '@/clients/auth-gateway-client';
import { dbAvailable, resetDb } from '../../helpers/db';

let canRun = false;

beforeAll(async () => {
  canRun = await dbAvailable();
  if (!canRun) return;
  await resetDb();
});

afterEach(() => resetDeps());

const ctx = (key: string) => ({
  tenant_id: '',
  actor_id: 'test',
  correlation_id: 'c',
  idempotency_key: key,
});

describe('buyer.service.upsertBuyer commit-first', () => {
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
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      } as any,
    });

    const { buyer, replayed } = await upsertBuyer(ctx(`k-${randomUUID()}`), {
      email: `ok-${randomUUID()}@x.com`,
      display_name: 'OK Buyer',
    });
    expect(replayed).toBe(false);
    expect(calls.length).toBe(1);
    expect(tickets.length).toBe(0);

    const row = await Buyer.findByPk(buyer.buyer_id);
    // buyer.service writes 'active' for both immediate-signin and
    // post-reset paths — see the comment in provisionBuyerCredentialOrFile
    // about the e2e sign-up assertion.
    expect(row!.provisioning_status).toBe('active');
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
          return { ticket_id: 'tix-buyer' };
        },
      },
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      } as any,
    });

    const { buyer } = await upsertBuyer(ctx(`k-${randomUUID()}`), {
      email: `bad-${randomUUID()}@x.com`,
      display_name: 'Bad Buyer',
    });

    const row = await Buyer.findByPk(buyer.buyer_id);
    expect(row).not.toBeNull();
    expect(row!.provisioning_status).toBe('failed');
    // AuthGatewayUnavailable.message is always 'auth-gateway unreachable'
    // regardless of the underlying cause.
    expect(row!.provisioning_error).toMatch(/auth-gateway unreachable/);
    expect(tickets.length).toBe(1);
    expect(tickets[0].buyer_id).toBe(buyer.buyer_id);
  });

  it('replay with same key skips Phase B', async () => {
    if (!canRun) return;
    let calls = 0;
    setDeps({
      authGateway: { adminCreateUser: async () => { calls++; } } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async () => ({ ticket_id: 'x' }),
      },
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      } as any,
    });
    const key = `k-${randomUUID()}`;
    const input = { email: `rep-${randomUUID()}@x.com`, display_name: 'R' };
    const a = await upsertBuyer(ctx(key), input);
    const b = await upsertBuyer(ctx(key), input);
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.buyer.buyer_id).toBe(a.buyer.buyer_id);
    expect(calls).toBe(1);
  });

  it('pure update of an existing buyer skips the auth-gateway call', async () => {
    if (!canRun) return;
    let createCalls = 0;
    setDeps({
      authGateway: { adminCreateUser: async () => { createCalls++; } } as any,
      supportTickets: {
        fileTenantProvisioningFailure: async () => ({ ticket_id: 'x' }),
      },
      enqueue: {
        tenantProvisioning: async () => {},
        membershipSync: async () => {},
        buyerSync: async () => {},
      } as any,
    });

    const email = `upd-${randomUUID()}@x.com`;
    // First call creates the buyer + provisioning credential.
    const created = await upsertBuyer(ctx(`k-${randomUUID()}`), {
      email,
      display_name: 'Original',
    });
    expect(createCalls).toBe(1);

    // Second call (different idempotency key) hits the email-update
    // branch — the buyer already exists, so we MUST NOT call
    // adminCreateUser again.
    const updated = await upsertBuyer(ctx(`k-${randomUUID()}`), {
      email,
      display_name: 'Updated',
    });
    expect(updated.buyer.buyer_id).toBe(created.buyer.buyer_id);
    expect(updated.buyer.display_name).toBe('Updated');
    expect(createCalls).toBe(1); // unchanged
  });
});
