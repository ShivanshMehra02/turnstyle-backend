/*
 * Scenario: organizer self-service registration. Register a new org
 * via POST /v1/organizers/register → sign in → /v1/me shows the new
 * tenant → /v1/tenants lists it.
 */

import { describe, it, expect } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, registerOrganizer } from '../helpers/auth.js';

describe('organizer self-service registration', () => {
  const email = `org-reg-${Date.now()}@example.test`;
  const password = 'org-reg-pw';
  const orgName = `Test Org ${Date.now()}`;

  it('registers, signs in, and sees the new tenant', async () => {
    // 1. Register
    const reg = await registerOrganizer(email, password, orgName);
    expect(reg.tenantId).toMatch(/^[0-9a-f-]{36}$/);
    expect(reg.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(reg.email).toBe(email);

    // 2. Sign in with the chosen password
    const bearer = await signIn('staff', email, password);
    expect(bearer).toBeTruthy();

    // 3. /v1/me shows the correct user
    const me = await httpOk<{ user: { email: string; kind: string }; memberships: any[] }>(
      `${endpoints.identityCore.http}/v1/me`,
      { bearer },
    );
    expect(me.user.email).toBe(email);
    expect(me.user.kind).toBe('staff');
    expect(me.memberships.length).toBeGreaterThanOrEqual(1);
    expect(me.memberships.some((m: any) => m.tenant_id === reg.tenantId)).toBe(true);

    // 4. /v1/tenants lists the new tenant
    const tenants = await httpOk<{ data: { tenant_id: string }[] }>(
      `${endpoints.identityCore.http}/v1/tenants`,
      { bearer },
    );
    expect(tenants.data.some((t) => t.tenant_id === reg.tenantId)).toBe(true);
  });

  it('replays idempotently on same email', async () => {
    const reg2 = await registerOrganizer(email, password, orgName);
    expect(reg2.email).toBe(email);
    expect(reg2.replayed).toBe(true);
  });
});
