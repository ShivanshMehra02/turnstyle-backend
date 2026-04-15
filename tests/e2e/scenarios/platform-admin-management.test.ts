/*
 * Scenario: platform-admin management via the Turnstyle tenant.
 * Seeded platform admin signs in → JWT has platform-admin group →
 * can hit admin-only endpoints.
 */

import { describe, it, expect } from 'vitest';
import { httpOk, http } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { platformAdminSignIn, signIn } from '../helpers/auth.js';

describe('platform-admin management', () => {
  it('platform admin JWT has platform-admin group', async () => {
    const bearer = await platformAdminSignIn();

    // Decode JWT claims (no verification — just reading the payload).
    const [, payload] = bearer.split('.');
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8'));
    expect(claims['cognito:groups']).toContain('platform-admin');
  });

  it('platform admin can access GET /v1/internal/admin/tenants', async () => {
    const bearer = await platformAdminSignIn();

    const res = await httpOk<{ data: any[] }>(
      `${endpoints.identityCore.http}/v1/internal/admin/tenants`,
      { bearer },
    );
    expect(Array.isArray(res.data)).toBe(true);
  });

  it('regular admin cannot access GET /v1/internal/admin/tenants', async () => {
    // alice is a tenant admin on Acme, not a platform admin
    const bearer = await signIn('staff', 'alice@acme.test', 'staff-pw');

    const res = await http(
      `${endpoints.identityCore.http}/v1/internal/admin/tenants`,
      { bearer },
    );
    expect(res.status).toBe(403);
  });
});
