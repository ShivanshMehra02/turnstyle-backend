/*
 * Scenario: kill box-office mid-orchestration, then bring it back.
 * The saga must replay from the durable state in the orders table
 * and converge to `issued`. Round-2 question fodder.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';
import { killService, startService } from '../helpers/docker.js';

describe('order: crash recovery', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const eventId  = '44444444-4444-4444-4444-444444444444';
  let bearer: string;

  beforeAll(async () => {
    await signUpBuyerViaIdentity('order-crash@example.test', 'pw-correcthorse');
    bearer = await signIn('buyer', 'order-crash@example.test', 'pw-correcthorse');
  });

  it('replays the order saga after a box-office crash', async () => {
    const seats = await httpOk<{ seats: { id: string }[] }>(
      `${endpoints.boxOffice.http}/v1/events/${eventId}/seats?status=available&limit=1`,
      { bearer, headers: { 'x-tenant-id': tenantId } },
    );
    const seatId = seats.seats[0]!.id;

    const order = await httpOk<{ orderId: string; paymentUrl: string }>(
      `${endpoints.boxOffice.http}/v1/orders`,
      {
        method: 'POST',
        bearer,
        body: { tenantId, eventId, seatIds: [seatId] },
        headers: { 'idempotency-key': `e2e:crash-order:${seatId}:1`, 'x-tenant-id': tenantId },
      },
    );

    // Kill box-office immediately. The saga is mid-orchestration —
    // hold has been placed, payment intent has been created, but
    // the saga hasn't observed the webhook yet.
    await killService('box-office');

    // Drive the payment to success against payment-gateway directly.
    await httpOk(`${order.paymentUrl}/__test__/complete`, {
      method: 'POST',
      body: { result: 'succeed' },
    });

    // Bring box-office back. Webhook delivery retries (per
    // payment-gateway's backoff schedule) will replay against the
    // restored receiver.
    await startService('box-office');

    const final = await waitFor(
      () =>
        withOwner('box_office', async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT status FROM orders WHERE id = $1',
            [order.orderId],
          );
          return rows[0]?.status === 'issued' ? rows[0] : null;
        }),
      { description: 'box-office order eventually = issued', timeoutMs: 90_000 },
    );
    expect(final.status).toBe('issued');
  });
});
