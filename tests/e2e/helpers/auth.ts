/*
 * Auth helpers. Sign in via auth-gateway and return the bearer token.
 * The auth-gateway HTTP surface is the only sanctioned way to mint a
 * token in the e2e suite — we deliberately do NOT mint JWTs locally,
 * because the whole point of the round-2 question is "how does the
 * staff/buyer split work end-to-end".
 */

import { httpOk, type HttpOptions } from './http.js';
import { endpoints } from './endpoints.js';

export type Kind = 'staff' | 'buyer';

export async function signIn(kind: Kind, email: string, password: string): Promise<string> {
  const res = await httpOk<{ accessToken: string }>(
    `${endpoints.authGateway.http}/v1/sessions`,
    {
      method: 'POST',
      body: { kind, email, password },
    },
  );
  return res.accessToken;
}

export async function signUpBuyerViaIdentity(email: string, password: string) {
  // Goes through identity-core, which provisions the credential row
  // in auth-gateway via the internal admin API. This is the
  // commit-first rollback path described in 05-auth-identity-seam.md.
  return httpOk<{ buyerId: string }>(
    `${endpoints.identityCore.http}/v1/buyers`,
    {
      method: 'POST',
      body: { email, password },
    },
  );
}

export async function registerOrganizer(
  email: string,
  password: string,
  orgName: string,
  displayName?: string,
) {
  return httpOk<{ tenantId: string; userId: string; email: string; replayed: boolean }>(
    `${endpoints.identityCore.http}/v1/organizers/register`,
    {
      method: 'POST',
      body: { email, password, org_name: orgName, display_name: displayName },
    },
  );
}

export async function platformAdminSignIn(): Promise<string> {
  return signIn('staff', 'sysadmin@turnstyle.local', 'admin-pw');
}

export async function inviteStaffViaIdentity(
  tenantId: string,
  email: string,
  role: 'owner' | 'admin' | 'agent' | 'viewer',
  bearer: string,
) {
  return httpOk<{ userId: string; tempPassword: string }>(
    `${endpoints.identityCore.http}/v1/tenants/${tenantId}/staff`,
    {
      method: 'POST',
      body: { email, role },
      bearer,
    },
  );
}

export const adminBearer = (): HttpOptions => ({
  bearer: process.env.E2E_ADMIN_BEARER ?? 'dev-admin-bearer-stub',
});
