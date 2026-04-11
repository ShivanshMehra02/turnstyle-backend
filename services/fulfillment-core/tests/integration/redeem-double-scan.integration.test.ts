// Double-scan: a ticket gets scanned twice. The first scan flips the
// ticket and writes is_first=true. The second scan must:
//
//   - return was_already_redeemed=true
//   - return the ORIGINAL redeemed_at (not the second scan's clock)
//   - if the second scanner_id differs from the first, set
//     support_attention_required=true (the support flag for fraud /
//     lost-ticket-reuse investigations)
//   - leave exactly one row in ticket_redemptions — the e2e contract
//     in tests/e2e/scenarios/double-scan.test.ts asserts this. The
//     support flag is computed from the original row's scanner_id,
//     not from a duplicate-attempt audit row.
//
// Both calls run with DIFFERENT idempotency keys — they're truly two
// separate scans, not a retry of the same scan. The wrapper will not
// dedupe them; the partial unique index on
// ticket_redemptions(ticket_id) WHERE is_first=true is what stops the
// second insert from creating a second row.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  seedBuyer,
  queryAsOwner,
  TENANT_A,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { startTestServer, call, TestRig } from "../helpers/grpc";
import { randomUUID } from "crypto";

describe("Redeem double-scan", () => {
  let rig: TestRig | null = null;
  let available = false;

  beforeAll(async () => {
    available = await ensureDb();
    if (available) rig = await startTestServer();
  });
  afterAll(async () => {
    if (rig) await rig.shutdown();
  });
  beforeEach(async () => {
    if (!available) return;
    await resetSchema();
    await seedTenants();
  });

  async function setupRedeemableTicket() {
    const ev = await seedMixedEvent(TENANT_A);
    const buyerId = randomUUID();
    await seedBuyer(buyerId, "buyer@example.com");
    const orderId = randomUUID();
    const baseCtx = {
      tenant_id: TENANT_A,
      actor_id: buyerId,
      correlation_id: randomUUID(),
    };

    await call(rig!.fulfillmentClient, "reserveHolds", {
      ctx: { ...baseCtx, idempotency_key: `reserve_holds:${orderId}:1` },
      order_id: orderId,
      event_id: ev.eventId,
      ttl_seconds: 60,
      items: [{ tier_id: ev.gaTierId, ga: { quantity: 1 } }],
    });
    await call(rig!.fulfillmentClient, "confirmHolds", {
      ctx: { ...baseCtx, idempotency_key: `confirm_holds:${orderId}:1` },
      order_id: orderId,
    });
    const issued = await call<any>(rig!.fulfillmentClient, "issueTickets", {
      ctx: { ...baseCtx, idempotency_key: `issue_tickets:${orderId}:1` },
      order_id: orderId,
      ticket_payload: { fields: { buyer_id: { string_value: buyerId } } },
    });
    const ticket = (issued.tickets ?? [])[0];
    return {
      ev,
      orderId,
      baseCtx,
      ticket,
      token: ticket.redemptionToken ?? ticket.redemption_token,
      ticketId: ticket.ticketId ?? ticket.ticket_id,
    };
  }

  test("same scanner: was_already_redeemed=true, no support flag", async () => {
    if (!available) return;
    const t = await setupRedeemableTicket();
    const scanner = randomUUID();

    const first = await call<any>(rig!.fulfillmentClient, "recordRedemption", {
      ctx: { ...t.baseCtx, idempotency_key: `record_redemption:${t.orderId}:1` },
      redemption_token: t.token,
      scanner_id: scanner,
      event_id: t.ev.eventId,
    });
    expect(first.wasAlreadyRedeemed ?? first.was_already_redeemed).toBe(false);

    const second = await call<any>(rig!.fulfillmentClient, "recordRedemption", {
      ctx: { ...t.baseCtx, idempotency_key: `record_redemption:${t.orderId}:2` },
      redemption_token: t.token,
      scanner_id: scanner,
      event_id: t.ev.eventId,
    });
    expect(second.wasAlreadyRedeemed ?? second.was_already_redeemed).toBe(true);
    expect(second.supportAttentionRequired ?? second.support_attention_required).toBe(false);

    // The original redeemed_at must be returned on the replay.
    const firstAt = first.redeemedAt ?? first.redeemed_at;
    const secondAt = second.redeemedAt ?? second.redeemed_at;
    expect(secondAt?.seconds ?? secondAt?.seconds).toEqual(firstAt?.seconds);
  });

  test("different scanner: support_attention_required=true", async () => {
    if (!available) return;
    const t = await setupRedeemableTicket();
    const scannerA = randomUUID();
    const scannerB = randomUUID();

    await call<any>(rig!.fulfillmentClient, "recordRedemption", {
      ctx: { ...t.baseCtx, idempotency_key: `record_redemption:${t.orderId}:1` },
      redemption_token: t.token,
      scanner_id: scannerA,
      event_id: t.ev.eventId,
    });
    const second = await call<any>(rig!.fulfillmentClient, "recordRedemption", {
      ctx: { ...t.baseCtx, idempotency_key: `record_redemption:${t.orderId}:2` },
      redemption_token: t.token,
      scanner_id: scannerB,
      event_id: t.ev.eventId,
    });
    expect(second.wasAlreadyRedeemed ?? second.was_already_redeemed).toBe(true);
    expect(second.supportAttentionRequired ?? second.support_attention_required).toBe(true);
  });

  test("two scans → exactly one ticket_redemptions row (the original is_first=true)", async () => {
    if (!available) return;
    const t = await setupRedeemableTicket();
    const scannerA = randomUUID();
    const scannerB = randomUUID();

    await call(rig!.fulfillmentClient, "recordRedemption", {
      ctx: { ...t.baseCtx, idempotency_key: `record_redemption:${t.orderId}:1` },
      redemption_token: t.token,
      scanner_id: scannerA,
      event_id: t.ev.eventId,
    });
    await call(rig!.fulfillmentClient, "recordRedemption", {
      ctx: { ...t.baseCtx, idempotency_key: `record_redemption:${t.orderId}:2` },
      redemption_token: t.token,
      scanner_id: scannerB,
      event_id: t.ev.eventId,
    });

    const auditRows = await queryAsOwner<{
      is_first: boolean;
      scanner_id: string;
    }>(
      `SELECT is_first, scanner_id::text AS scanner_id
         FROM ticket_redemptions WHERE ticket_id = $1`,
      [t.ticketId]
    );
    // The e2e contract: exactly one row total. The winning row holds
    // the FIRST scanner_id; the support_attention flag on the response
    // captures the fact that scanner B differed from scanner A.
    expect(auditRows.length).toBe(1);
    expect(auditRows[0]!.is_first).toBe(true);
    expect(auditRows[0]!.scanner_id).toBe(scannerA);
  });
});
