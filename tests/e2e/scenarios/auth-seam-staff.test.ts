/*
 * Scenario: staff invite via identity-core -> password reset via
 * auth-gateway -> staff sign-in -> token has cognito:groups -> admin
 * REST endpoints accept the token. The cognito:groups claim is
 * what admin-ui's middleware switches on.
 */

import { describe, it, expect } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, inviteStaffViaIdentity, adminBearer } from '../helpers/auth.js';

describe('auth seam: staff', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';

  it('invites staff, resets password, signs in with admin claims', async () => {
    const admin = adminBearer();
    const email = `seam-staff-${Date.now()}@acme.test`;

    const invite = await inviteStaffViaIdentity(
      tenantId,
      email,
      'admin',
      admin.bearer!,
    );
    expect(invite.userId).toMatch(/^[0-9a-f-]{36}$/);

    // Use the temp password to set a real one via auth-gateway.
    await httpOk(`${endpoints.authGateway.http}/v1/passwords/reset`, {
      method: 'POST',
      body: { email, currentPassword: invite.tempPassword, newPassword: 'pw-newhotness' },
    });

    const bearer = await signIn('staff', email, 'pw-newhotness');

    // Decode the JWT body without verifying — we just want the claims.
    const [, payload] = bearer.split('.');
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8'));
    expect(claims['cognito:groups']).toContain(`tenant:${tenantId}:admin`);

    // The admin REST endpoint must accept it.
    const me = await httpOk<{ user: { email: string } }>(
      `${endpoints.identityCore.http}/v1/me`,
      { bearer },
    );
    expect(me.user.email).toBe(email);
  });
});
