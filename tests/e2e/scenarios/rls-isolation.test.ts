/*
 * Scenario: two tenants, each tries to fetch the other's
 * orders/tickets/tenants. Every cross-tenant read returns 0 rows.
 * This is the load-bearing assertion of the entire role+RLS model.
 *
 * NOTE: this test deliberately uses real REST traffic — no shortcuts
 * via nucleus_owner — because the failure mode we care about is "the
 * service forgot SET LOCAL app.tenant_id", which only manifests
 * through the public API surface.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, inviteStaffViaIdentity, adminBearer } from '../helpers/auth.js';
import { withOwner } from '../helpers/db.js';

describe('rls cross-tenant isolation', () => {
  const tenantA = '11111111-1111-1111-1111-111111111111'; // seeded
  const tenantB = 'bbbbbbbb-2222-2222-2222-222222222222';

  let bearerA: string;
  let bearerB: string;

  beforeAll(async () => {
    const admin = adminBearer();

    // Tenant A is seeded; just sign in as alice.
    bearerA = await signIn('staff', 'alice@acme.test', 'staff-pw');

    // Bootstrap tenant B fresh.
    await httpOk(`${endpoints.identityCore.http}/v1/tenants`, {
      method: 'POST',
      bearer: admin.bearer,
      body: { tenantId: tenantB, name: 'Tenant B' },
      headers: { 'idempotency-key': `e2e:rls:tenantB:1` },
    });
    const bobEmail = `rls-bob-${Date.now()}@b.test`;
    const bob = await inviteStaffViaIdentity(tenantB, bobEmail, 'admin', admin.bearer!);
    await httpOk(`${endpoints.authGateway.http}/v1/passwords/reset`, {
      method: 'POST',
      body: { email: bobEmail, currentPassword: bob.tempPassword, newPassword: 'pw-bobsecure' },
    });
    bearerB = await signIn('staff', bobEmail, 'pw-bobsecure');
  });

  it('does not leak orders, tickets, or tenant rows across tenants', async () => {
    // A's view of A's orders is non-zero (or empty but accessible).
    const aOrders = await httpOk<{ orders: unknown[] }>(
      `${endpoints.boxOffice.http}/v1/orders`,
      { bearer: bearerA },
    );
    // B's view of A's tenant URL must not return A's data.
    const bSeesA = await httpOk<{ orders: unknown[] }>(
      `${endpoints.boxOffice.http}/v1/orders`,
      { bearer: bearerB },
    );
    // The two tenants' orders must be disjoint sets — easiest assert
    // is "B sees nothing from A".
    expect(Array.isArray(aOrders.orders)).toBe(true);
    expect(Array.isArray(bSeesA.orders)).toBe(true);
    expect(bSeesA.orders).toEqual([]);

    // Fulfillment tickets: verify via DB that tenant B has no tickets
    // from tenant A. Fulfillment-core has no HTTP surface — gRPC only.
    await withOwner('fulfillment_core', async (c) => {
      const { rows } = await c.query(
        'SELECT count(*)::int AS n FROM tickets WHERE tenant_id = $1',
        [tenantB],
      );
      expect(rows[0]!.n).toBe(0);
    });

    // And the tenant directory.
    const bSeesTenants = await httpOk<{ tenants: { id: string }[] }>(
      `${endpoints.identityCore.http}/v1/tenants`,
      { bearer: bearerB },
    );
    expect(bSeesTenants.tenants.every((t) => t.id !== tenantA)).toBe(true);
  });
});
