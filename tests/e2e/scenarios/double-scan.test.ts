/*
 * Scenario: scan the same ticket twice. Exactly one redemption row,
 * second call returns was_already_redeemed=true (or the REST analog,
 * 200 with already=true). The idempotency contract is the round-2
 * trap — naive impls increment the redemption counter twice.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { http, httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn, signUpBuyerViaIdentity } from '../helpers/auth.js';
import { waitFor } from '../helpers/wait.js';
import { withOwner } from '../helpers/db.js';

describe('double-scan idempotency', () => {
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const eventId  = '44444444-4444-4444-4444-444444444444';
  let buyerBearer: string;
  let staffBearer: string;
  let qr: string;
  let ticketId: string;
  const buyerEmail = `double-scan-${Date.now()}@example.test`;

  beforeAll(async () => {
    await signUpBuyerViaIdentity(buyerEmail, 'pw-correcthorse');
    buyerBearer = await signIn('buyer', buyerEmail, 'pw-correcthorse');
    staffBearer = await signIn('staff', 'alice@acme.test', 'staff-pw');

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
        headers: { 'idempotency-key': `e2e:double-scan:${seats.data[0]!.id}:1`, 'x-tenant-id': tenantId },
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
      { description: 'ticket QR available' },
    );
    qr = ticket.qr;
    ticketId = ticket.ticketId;
  });

  it('records exactly one redemption regardless of scan count', async () => {
    const first = await httpOk<{ alreadyRedeemed?: boolean }>(
      `${endpoints.scannerIngest.http}/v1/scans`,
      { method: 'POST', bearer: staffBearer, body: { qr, gate: 'gate-1' } },
    );
    expect(first.alreadyRedeemed ?? false).toBe(false);

    const second = await http<{ alreadyRedeemed?: boolean }>(
      `${endpoints.scannerIngest.http}/v1/scans`,
      { method: 'POST', bearer: staffBearer, body: { qr, gate: 'gate-1' } },
    );
    // Either 200 with alreadyRedeemed=true or 409 — both are valid
    // representations of the idempotent replay. We accept either.
    expect([200, 409]).toContain(second.status);
    if (second.status === 200) {
      expect(second.body.alreadyRedeemed).toBe(true);
    }

    const count = await waitFor(
      () =>
        withOwner('fulfillment_core', async (c) => {
          const { rows } = await c.query<{ n: string }>(
            'SELECT count(*)::text AS n FROM ticket_redemptions WHERE ticket_id = $1',
            [ticketId],
          );
          return Number(rows[0]!.n) === 1 ? 1 : null;
        }),
      { description: 'fulfillment has exactly one redemption row' },
    );
    expect(count).toBe(1);
  });
});
