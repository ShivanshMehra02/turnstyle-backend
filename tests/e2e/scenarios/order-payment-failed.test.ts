/*
 * Scenario: payment fails -> ReleaseHolds runs -> seats and GA
 * counters are restored. The compensator is the round-1 candidate
 * trap; missing it leaves the venue oversold.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';

describe('order: payment failed releases holds', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const eventId  = '44444444-4444-4444-4444-444444444444';
  let bearer: string;
  const buyerEmail = `order-fail-${Date.now()}@example.test`;

  beforeAll(async () => {
    await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');
    bearer = await signIn('buyer', buyerEmail, 'pw-correcthorse');
  });

  it('releases held seats when payment fails', async () => {
    const seats = await httpOk<{ data: { id: string }[] }>(
      `${endpoints.boxOffice.http}/v1/events/${eventId}/seats?status=available&limit=1`,
      { bearer, headers: { 'x-tenant-id': tenantId } },
    );
    const seatId = seats.data[0]!.id;

    const order = await httpOk<{ orderId: string; paymentUrl: string }>(
      `${endpoints.boxOffice.http}/v1/orders`,
      {
        method: 'POST',
        bearer,
        body: { tenantId, eventId, seatIds: [seatId] },
        headers: { 'idempotency-key': `e2e:fail-order:${seatId}:1`, 'x-tenant-id': tenantId },
      },
    );

    await httpOk(`${order.paymentUrl}/__test__/complete`, {
      method: 'POST',
      body: { result: 'fail' },
    });

    await waitFor(
      () =>
        withOwner('box_office', async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT status FROM orders WHERE id = $1',
            [order.orderId],
          );
          return rows[0]?.status === 'payment_failed' ? rows[0] : null;
        }),
      { description: 'box-office order = payment_failed' },
    );

    const seat = await withOwner('fulfillment_core', async (c) => {
      const { rows } = await c.query<{ status: string }>(
        'SELECT status FROM event_seats WHERE id = $1',
        [seatId],
      );
      return rows[0];
    });
    expect(seat?.status).toBe('available');
  });
});
