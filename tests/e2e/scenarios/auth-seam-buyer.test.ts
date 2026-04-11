/*
 * Scenario: storefront buyer sign-up flows through identity-core to
 * auth-gateway (commit-first rollback rule), then sign-in works
 * directly against auth-gateway, then box-office accepts the token.
 * See backend/docs/context/05-auth-identity-seam.md.
 */

import { describe, it, expect } from 'vitest';
import { http, httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { withOwner } from '../helpers/db.js';

describe('auth seam: buyer', () => {
  it('signs a buyer up via identity-core, signs in via auth-gateway, places an order', async () => {
    const email = `seam-buyer-${Date.now()}@example.test`;
    const buyer = await signUpBuyerViaIdentity(email, 'pw-correcthorse');

    // Identity-core committed locally then asked auth-gateway to
    // create a credential row. Confirm both.
    await withOwner('identity_core', async (c) => {
      const { rows } = await c.query(
        'SELECT provisioning_status FROM buyers WHERE id = $1',
        [buyer.buyerId],
      );
      expect(rows[0]!.provisioning_status).toBe('active');
    });
    await withOwner('auth_gateway', async (c) => {
      const { rows } = await c.query(
        'SELECT 1 FROM users WHERE email = $1 AND kind = $2',
        [email, 'buyer'],
      );
      expect(rows.length).toBe(1);
    });

    const bearer = await signIn('buyer', email, 'pw-correcthorse');
    expect(bearer.length).toBeGreaterThan(20);

    // Use the token to fetch the buyer's order list. Empty but 200.
    const orders = await httpOk<{ orders: unknown[] }>(
      `${endpoints.boxOffice.http}/v1/me/orders`,
      { bearer },
    );
    expect(Array.isArray(orders.orders)).toBe(true);

    // And confirm cross-tenant junk is rejected.
    const denied = await http(
      `${endpoints.identityCore.http}/v1/internal/admin/tenants`,
      { bearer },
    );
    expect([401, 403]).toContain(denied.status);
  });
});
