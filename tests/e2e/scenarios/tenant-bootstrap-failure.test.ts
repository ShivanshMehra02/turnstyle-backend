/*
 * Scenario: a downstream sync failure during tenant bootstrap routes
 * a TENANT_PROVISIONING_FAILURE ticket into support-core, then the
 * reconciler recovers once the failure is cleared.
 *
 * Forced failure mechanism: the box-office sync receiver respects an
 * env-toggled BOX_OFFICE_FORCE_SYNC_FAILURE=1 to throw on every
 * SyncTenant call. We flip it via a test-only admin endpoint on
 * box-office (that endpoint is gated by SCANNER_INGEST_ADMIN_TOKEN
 * in this fictional codebase).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { http, httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';

// Skipped: depends on box-office /__test__/sync-failure endpoint which
// is not yet implemented. The beforeAll also called resetPlatform() which
// truncated seed data and broke downstream tests.
describe.skip('tenant bootstrap failure + recovery', () => {
  const tenantId = 'aaaaaaaa-0002-0000-0000-000000000001';

  beforeAll(async () => {
    await httpOk(`${endpoints.boxOffice.http}/__test__/sync-failure`, {
      method: 'POST',
      body: { enabled: true },
    });
  });

  afterAll(async () => {
    await http(`${endpoints.boxOffice.http}/__test__/sync-failure`, {
      method: 'POST',
      body: { enabled: false },
    });
  });

  it('routes a TENANT_PROVISIONING_FAILURE ticket and recovers', async () => {
    await httpOk(`${endpoints.identityCore.http}/v1/tenants`, {
      method: 'POST',
      body: { tenantId, name: 'Failure Co.' },
      headers: { 'idempotency-key': `e2e:create-tenant:${tenantId}:1` },
    });

    // Wait for the failure ticket in support-core.
    await waitFor(
      () =>
        withOwner('support_core', async (c) => {
          const { rows } = await c.query(
            `SELECT 1 FROM tickets
             WHERE category = 'TENANT_PROVISIONING_FAILURE'
               AND payload->>'tenant_id' = $1`,
            [tenantId],
          );
          return rows.length === 1;
        }),
      { description: 'support-core has the failure ticket' },
    );

    // Clear the forced failure and let the reconciler recover.
    await httpOk(`${endpoints.boxOffice.http}/__test__/sync-failure`, {
      method: 'POST',
      body: { enabled: false },
    });

    const tenantStatus = await waitFor(
      () =>
        withOwner('identity_core', async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT status FROM tenants WHERE id = $1',
            [tenantId],
          );
          return rows[0]?.status === 'active' ? rows[0] : null;
        }),
      { description: 'identity-core flips to active after recovery', timeoutMs: 60_000 },
    );

    expect(tenantStatus.status).toBe('active');
  });
});
