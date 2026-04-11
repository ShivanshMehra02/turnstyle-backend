/*
 * Scenario: a buyer trying to sign in as staff (and vice versa) is
 * refused at the auth-gateway. The `kind` field is part of the
 * credential row, not just a tag — auth-gateway rejects mismatched
 * sign-ins with 401 BEFORE checking the password.
 */

import { describe, it, expect } from 'vitest';
import { http } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signUpBuyerViaIdentity } from '../helpers/auth.js';

describe('auth seam: cross-kind login refused', () => {
  it('refuses a buyer signing in as staff and vice versa', async () => {
    const buyerEmail = `xkind-buyer-${Date.now()}@example.test`;
    await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');

    // Buyer trying to sign in as staff.
    const wrong1 = await http(`${endpoints.authGateway.http}/v1/sessions`, {
      method: 'POST',
      body: { kind: 'staff', email: buyerEmail, password: 'pw-correcthorse' },
    });
    expect(wrong1.status).toBe(401);

    // Existing staff trying to sign in as buyer (using the seeded
    // alice@acme.test from scripts/seed-dev.ts).
    const wrong2 = await http(`${endpoints.authGateway.http}/v1/sessions`, {
      method: 'POST',
      body: { kind: 'buyer', email: 'alice@acme.test', password: 'staff-pw' },
    });
    expect(wrong2.status).toBe(401);
  });
});
