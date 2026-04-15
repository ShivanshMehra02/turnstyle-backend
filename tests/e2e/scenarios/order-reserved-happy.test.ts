/*
 * Scenario: full reserved-seat order — draft -> hold -> pay -> issue.
 *
 * Touches box-office, fulfillment-core, payment-gateway. Asserts the
 * saga reaches `issued`, that fulfillment seats flip to `issued`,
 * and that exactly one ticket row exists.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';

describe('order: reserved happy path', () => {
  // Seeded by scripts/seed-dev.ts.
  const tenantId  = '11111111-1111-1111-1111-111111111111';
  const eventId   = '44444444-4444-4444-4444-444444444444';
  const buyerEmail = `order-reserved-${Date.now()}@example.test`;
  let bearer: string;
  let buyerId: string;

  beforeAll(async () => {
    const buyer = await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');
    buyerId = buyer.buyerId;
    bearer = await signIn('buyer', buyerEmail, 'pw-correcthorse');
  });

  it('completes a reserved-seat order', async () => {
    // Pick the first available seat in the front-reserved tier.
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
        headers: { 'idempotency-key': `e2e:reserved-order:${seatId}:1`, 'x-tenant-id': tenantId },
      },
    );

    // Drive the hosted payment page to success.
    await httpOk(`${order.paymentUrl}/__test__/complete`, {
      method: 'POST',
      body: { result: 'succeed' },
    });

    const final = await waitFor(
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
    expect(final.status).toBe('issued');

    await withOwner('fulfillment_core', async (c) => {
      const { rows } = await c.query<{ status: string }>(
        'SELECT status FROM event_seats WHERE id = $1',
        [seatId],
      );
      expect(rows[0]!.status).toBe('issued');

      const { rows: tix } = await c.query(
        `SELECT 1 FROM tickets WHERE order_id = $1`,
        [order.orderId],
      );
      expect(tix.length).toBe(1);
    });
  });
});
