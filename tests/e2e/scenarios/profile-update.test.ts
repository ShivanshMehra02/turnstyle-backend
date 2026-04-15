/*
 * Scenario: PATCH /v1/me profile update for staff and buyer users.
 */

import { describe, it, expect } from 'vitest';
import { http, httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';

describe('PATCH /v1/me', () => {
  it('staff can update display_name', async () => {
    // Sign in as alice (seeded admin)
    const bearer = await signIn('staff', 'alice@acme.test', 'staff-pw');

    const newName = `Alice Updated ${Date.now()}`;
    const patched = await httpOk<{ user: { display_name: string } }>(
      `${endpoints.identityCore.http}/v1/me`,
      { method: 'PATCH', bearer, body: { display_name: newName } },
    );
    expect(patched.user.display_name).toBe(newName);

    // GET confirms the update persisted
    const me = await httpOk<{ user: { display_name: string } }>(
      `${endpoints.identityCore.http}/v1/me`,
      { bearer },
    );
    expect(me.user.display_name).toBe(newName);
  });

  it('buyer can update display_name', async () => {
    const email = `patch-buyer-${Date.now()}@example.test`;
    const password = 'buyer-patch-pw';
    await signUpBuyerViaIdentity(email, password);
    const bearer = await signIn('buyer', email, password);

    const newName = `Buyer Updated ${Date.now()}`;
    const patched = await httpOk<{ user: { display_name: string } }>(
      `${endpoints.identityCore.http}/v1/me`,
      { method: 'PATCH', bearer, body: { display_name: newName } },
    );
    expect(patched.user.display_name).toBe(newName);

    const me = await httpOk<{ user: { display_name: string } }>(
      `${endpoints.identityCore.http}/v1/me`,
      { bearer },
    );
    expect(me.user.display_name).toBe(newName);
  });

  it('empty body is a no-op', async () => {
    const bearer = await signIn('staff', 'alice@acme.test', 'staff-pw');

    const before = await httpOk<{ user: { display_name: string } }>(
      `${endpoints.identityCore.http}/v1/me`,
      { bearer },
    );

    const after = await httpOk<{ user: { display_name: string } }>(
      `${endpoints.identityCore.http}/v1/me`,
      { method: 'PATCH', bearer, body: {} },
    );
    expect(after.user.display_name).toBe(before.user.display_name);
  });
});
