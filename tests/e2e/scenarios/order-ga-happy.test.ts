/*
 * Scenario: GA (general admission) happy-path order. Same shape as
 * the reserved test but exercises the GA capacity counter branch
 * inside fulfillment-core (no seat IDs, just a quantity).
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';

describe('order: GA happy path', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const eventId  = '44444444-4444-4444-4444-444444444444';
  let bearer: string;
  const buyerEmail = `order-ga-${Date.now()}@example.test`;

  beforeAll(async () => {
    await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');
    bearer = await signIn('buyer', buyerEmail, 'pw-correcthorse');
  });

  it('completes a GA order and decrements remaining capacity', async () => {
    const tier = await httpOk<{ tierId: string; remaining: number }>(
      `${endpoints.boxOffice.http}/v1/events/${eventId}/tiers?kind=ga`,
      { bearer, headers: { 'x-tenant-id': tenantId } },
    );
    const startRemaining = tier.remaining;
    // Keep this scenario rerun-safe against a warm stack. A fixed
    // idempotency key would replay the original order and make the
    // "remaining capacity dropped by 2" assertion look stale.
    const idempotencyKey = `e2e:ga-order:${tier.tierId}:${Date.now()}`;

    const order = await httpOk<{ orderId: string; paymentUrl: string }>(
      `${endpoints.boxOffice.http}/v1/orders`,
      {
        method: 'POST',
        bearer,
        body: { tenantId, eventId, gaTierId: tier.tierId, quantity: 2 },
        headers: { 'idempotency-key': idempotencyKey, 'x-tenant-id': tenantId },
      },
    );

    await httpOk(`${order.paymentUrl}/__test__/complete`, {
      method: 'POST',
      body: { result: 'succeed' },
    });

    await waitFor(
      () =>
        withOwner('box_office', async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT status FROM orders WHERE id = $1',
            [order.orderId],
          );
          return rows[0]?.status === 'issued' ? rows[0] : null;
        }),
      { description: 'box-office order = issued' },
    );

    const after = await httpOk<{ remaining: number }>(
      `${endpoints.boxOffice.http}/v1/events/${eventId}/tiers/${tier.tierId}`,
      { bearer, headers: { 'x-tenant-id': tenantId } },
    );
    expect(after.remaining).toBe(startRemaining - 2);
  });
});
