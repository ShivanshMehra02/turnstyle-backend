/*
 * Scenario: redeem a ticket via scanner-ingest. After issuing a
 * ticket through the order flow, scan its QR via scanner-ingest's
 * /v1/scans endpoint and assert fulfillment-core's ticket flips to
 * `redeemed`.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';

describe('redemption', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const eventId  = '44444444-4444-4444-4444-444444444444';
  let buyerBearer: string;
  let staffBearer: string;
  let ticketQr: string;
  let ticketId: string;
  const buyerEmail = `redeem-${Date.now()}@example.test`;

  beforeAll(async () => {
    await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');
    buyerBearer = await signIn('buyer', buyerEmail, 'pw-correcthorse');
    staffBearer = await signIn('staff', 'alice@acme.test', 'staff-pw');

    // Order + complete payment.
    const seats = await httpOk<{ data: { id: string }[] }>(
      `${endpoints.boxOffice.http}/v1/events/${eventId}/seats?status=available&limit=1`,
      { bearer: buyerBearer, headers: { 'x-tenant-id': tenantId } },
    );
    const order = await httpOk<{ orderId: string; paymentUrl: string }>(
      `${endpoints.boxOffice.http}/v1/orders`,
      {
        method: 'POST',
        bearer: buyerBearer,
        body: { tenantId, eventId, seatIds: [seats.data[0]!.id] },
        headers: { 'idempotency-key': `e2e:redeem:${seats.data[0]!.id}:1`, 'x-tenant-id': tenantId },
      },
    );
    await httpOk(`${order.paymentUrl}/__test__/complete`, {
      method: 'POST',
      body: { result: 'succeed' },
    });

    const ticket = await waitFor(
      async () => {
        const t = await httpOk<{ ticketId: string; qr: string } | null>(
          `${endpoints.boxOffice.http}/v1/orders/${order.orderId}/tickets`,
          { bearer: buyerBearer, headers: { 'x-tenant-id': tenantId } },
        );
        return t && t.qr ? t : null;
      },
      { description: 'ticket QR available', timeoutMs: 60_000 },
    );
    ticketQr = ticket.qr;
    ticketId = ticket.ticketId;
  });

  it('flips a ticket to redeemed after a scan', async () => {
    await httpOk(`${endpoints.scannerIngest.http}/v1/scans`, {
      method: 'POST',
      bearer: staffBearer,
      body: { qr: ticketQr, gate: 'gate-1' },
    });

    const status = await waitFor(
      () =>
        withOwner('fulfillment_core', async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT status FROM tickets WHERE id = $1',
            [ticketId],
          );
          return rows[0]?.status === 'redeemed' ? rows[0] : null;
        }),
      { description: 'fulfillment ticket = redeemed' },
    );
    expect(status.status).toBe('redeemed');
  });
});
