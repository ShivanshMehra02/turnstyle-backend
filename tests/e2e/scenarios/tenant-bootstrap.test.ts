/*
 * Scenario: tenant bootstrap propagates through the full sync chain.
 *
 * identity-core CreateTenant -> support-core (FIRST in chain) ->
 * box-office -> fulfillment-core -> scanner-ingest. Tenant flips
 * to `active` only after every downstream has acknowledged the
 * push. See backend/docs/context/03-state-sync.md.
 */

import { describe, it, expect } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';

describe('tenant bootstrap', () => {
  // Use a unique tenant ID so this test doesn't collide with the seeded
  // Acme tenant. resetPlatform() was removed because it truncates seed
  // data that other e2e tests depend on.
  const tenantId = 'bbbbbbbb-0001-0000-0000-e2eb007f1a01';

  it('propagates a new tenant through the full sync chain', async () => {
    await httpOk(`${endpoints.identityCore.http}/v1/tenants`, {
      method: 'POST',
      body: { tenantId, name: 'E2E Bootstrap Co.' },
      headers: { 'idempotency-key': `e2e:create-tenant:${tenantId}:1` },
    });

    // Each downstream maintains a local projection table named
    // `tenants` with at least {id, status}. Wait for all four to
    // have the row, then assert identity-core flipped to active.
    const downstreams = ['support_core', 'box_office', 'fulfillment_core', 'scanner_ingest'] as const;
    for (const db of downstreams) {
      await waitFor(
        async () =>
          withOwner(db, async (c) => {
            const { rows } = await c.query(
              'SELECT 1 FROM tenants WHERE id = $1',
              [tenantId],
            );
            return rows.length === 1;
          }),
        { description: `${db}.tenants has the new row`, timeoutMs: 60_000 },
      );
    }

    const status = await waitFor(
      () =>
        withOwner('identity_core', async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT status FROM tenants WHERE id = $1',
            [tenantId],
          );
          return rows[0]?.status === 'active' ? rows[0] : null;
        }),
      { description: 'identity_core.tenants.status = active' },
    );

    expect(status.status).toBe('active');
  });
});
