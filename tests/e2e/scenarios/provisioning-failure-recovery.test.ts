/*
 * Scenario: auth-gateway is unreachable when identity-core tries to
 * provision a staff credential. The local identity-core row commits
 * with provisioning_status='failed'; the reconciler retries once
 * auth-gateway returns and converges to 'provisioned'. The commit-first
 * rollback rule is the locked decision in 05-auth-identity-seam.md.
 */

import { describe, it, expect } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { inviteStaffViaIdentity, adminBearer } from '../helpers/auth.js';
import { withOwner } from '../helpers/db.js';
import { waitFor } from '../helpers/wait.js';
import { pauseService, unpauseService } from '../helpers/docker.js';

describe('auth seam: provisioning failure recovery', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';

  it('marks failed locally and recovers via reconciler', async () => {
    const admin = adminBearer();
    const email = `prov-fail-${Date.now()}@acme.test`;

    await pauseService('auth-gateway');
    try {
      // identity-core should still 200 (commit-first), with the row
      // marked failed. If it 5xx's, it broke the rollback rule.
      const invite = await inviteStaffViaIdentity(tenantId, email, 'staff', admin.bearer!);
      expect(invite.userId).toBeTruthy();

      const status = await withOwner('identity_core', async (c) => {
        const { rows } = await c.query<{ provisioning_status: string }>(
          'SELECT provisioning_status FROM users WHERE id = $1',
          [invite.userId],
        );
        return rows[0]?.provisioning_status;
      });
      expect(status).toBe('failed');
    } finally {
      await unpauseService('auth-gateway');
    }

    // Trigger the reconciler explicitly so the test isn't waiting on
    // the cron interval.
    await httpOk(`${endpoints.identityCore.http}/v1/internal/reconcile/auth-provisioning`, {
      method: 'POST',
      bearer: adminBearer().bearer,
    });

    await waitFor(
      () =>
        withOwner('identity_core', async (c) => {
          const { rows } = await c.query<{ provisioning_status: string }>(
            "SELECT provisioning_status FROM users WHERE email = $1",
            [email],
          );
          return rows[0]?.provisioning_status === 'provisioned' ? rows[0] : null;
        }),
      { description: 'reconciler flips provisioning_status to provisioned', timeoutMs: 60_000 },
    );
  });
});
