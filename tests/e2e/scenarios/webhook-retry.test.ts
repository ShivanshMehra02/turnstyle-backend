/*
 * Scenario: kill box-office's webhook receiver, trigger a payment
 * webhook, assert payment-gateway records a delivery failure and
 * keeps retrying with backoff. Restore box-office, assert eventual
 * success and the order completes.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';
import { killService, startService } from '../helpers/docker.js';

describe('webhook retry with backoff', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const eventId  = '44444444-4444-4444-4444-444444444444';
  let bearer: string;
  const buyerEmail = `webhook-retry-${Date.now()}@example.test`;

  beforeAll(async () => {
    await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');
    bearer = await signIn('buyer', buyerEmail, 'pw-correcthorse');
  });

  afterAll(async () => {
    // Always restore box-office even if the test fails.
    await startService('box-office');
  });

  it('retries the webhook until box-office is back', async () => {
    const seats = await httpOk<{ data: { id: string }[] }>(
      `${endpoints.boxOffice.http}/v1/events/${eventId}/seats?status=available&limit=1`,
      { bearer, headers: { 'x-tenant-id': tenantId } },
    );
    const order = await httpOk<{ orderId: string; paymentUrl: string }>(
      `${endpoints.boxOffice.http}/v1/orders`,
      {
        method: 'POST',
        bearer,
        body: { tenantId, eventId, seatIds: [seats.data[0]!.id] },
        headers: { 'idempotency-key': `e2e:webhook-retry:${seats.data[0]!.id}:1`, 'x-tenant-id': tenantId },
      },
    );

    await killService('box-office');

    await httpOk(`${order.paymentUrl}/__test__/complete`, {
      method: 'POST',
      body: { result: 'succeed' },
    });

    // Expect at least one failed delivery attempt recorded.
    await waitFor(
      () =>
        withOwner('payment_gateway', async (c) => {
          const { rows } = await c.query<{ n: string }>(
            `SELECT count(*)::text AS n FROM webhook_deliveries
             WHERE status IN ('failed', 'dead') AND attempt_count >= 1`,
          );
          return Number(rows[0]!.n) >= 1 ? rows[0] : null;
        }),
      { description: 'payment-gateway recorded a failed delivery', timeoutMs: 30_000 },
    );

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
      { description: 'order eventually issued after retry', timeoutMs: 120_000 },
    );
    expect(final.status).toBe('issued');
  });
});
