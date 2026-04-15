/*
 * Scenario: 20 concurrent POST /orders against a 10-seat GA tier.
 * Exactly 10 succeed, 10 fail with sold-out (or get queued and
 * eventually fail). The hold-counter must be transactional or the
 * venue oversells.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { http, httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';

describe('oversell stress', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  let bearer: string;
  let eventId: string;
  let tierId: string;
  const buyerEmail = `oversell-${Date.now()}@example.test`;

  beforeAll(async () => {
    await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');
    bearer = await signIn('buyer', buyerEmail, 'pw-correcthorse');

    // Provision a fresh 10-seat GA tier so we don't blow through the
    // seeded event's capacity.
    const { event, tier } = await httpOk<{ event: { id: string }; tier: { id: string } }>(
      `${endpoints.boxOffice.http}/__test__/fixtures/ga-event`,
      {
        method: 'POST',
        body: { tenantId, gaCapacity: 10 },
      },
    );
    eventId = event.id;
    tierId = tier.id;
  });

  it('caps successful orders at the GA capacity', async () => {
    const attempts = Array.from({ length: 20 }, (_, i) =>
      http<{ orderId?: string; error?: string }>(
        `${endpoints.boxOffice.http}/v1/orders`,
        {
          method: 'POST',
          bearer,
          body: { tenantId, eventId, gaTierId: tierId, quantity: 1 },
          headers: {
            'idempotency-key': `e2e:oversell:${eventId}:${i}:1`,
            'x-tenant-id': tenantId,
          },
        },
      ),
    );
    const results = await Promise.all(attempts);

    const succeeded = results.filter((r) => r.status >= 200 && r.status < 300).length;
    const failed = results.length - succeeded;

    expect(succeeded).toBe(10);
    expect(failed).toBe(10);
  });
});
