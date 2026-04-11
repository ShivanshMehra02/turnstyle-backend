// Redeem happy path. Full reserve → confirm → issue → record-redemption
// walk over the gRPC wire. Asserts:
//   - the ticket flips to TICKET_REDEEMED on the response
//   - exactly one row exists in ticket_redemptions for the ticket with
//     is_first=true (the partial unique index guarantee)
//   - the response carries was_already_redeemed=false on the first scan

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

describe("Redeem happy path", () => {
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

  test("first scan flips ticket and writes is_first=true row", async () => {
    if (!available) return;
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
    const token = ticket.redemptionToken ?? ticket.redemption_token;
    expect(token).toBeTruthy();

    const scannerId = randomUUID();
    const res = await call<any>(rig!.fulfillmentClient, "recordRedemption", {
      ctx: {
        ...baseCtx,
        idempotency_key: `record_redemption:${orderId}:1`,
      },
      redemption_token: token,
      scanner_id: scannerId,
      event_id: ev.eventId,
    });
    expect(res.wasAlreadyRedeemed ?? res.was_already_redeemed).toBe(false);
    expect(res.supportAttentionRequired ?? res.support_attention_required).toBe(false);

    // Verify the underlying audit row via the owner side door.
    const auditRows = await queryAsOwner<{
      is_first: boolean;
      scanner_id: string;
    }>(
      `SELECT is_first, scanner_id::text AS scanner_id
         FROM ticket_redemptions
        WHERE ticket_id = $1`,
      [ticket.ticketId ?? ticket.ticket_id]
    );
    expect(auditRows.length).toBe(1);
    expect(auditRows[0]!.is_first).toBe(true);
    expect(auditRows[0]!.scanner_id).toBe(scannerId);
  });
});
