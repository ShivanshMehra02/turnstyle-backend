// Redemption via pre-hashed scan code. Exercises the scanner-ingest
// push-back path: the caller (scanner-ingest) only ever stored the
// sha256(scan_code) hex and cannot pass the plaintext. The
// RecordRedemptionRequest.scan_code_hash field lets the handler skip
// its own re-hashing step and look up the ticket by the hash directly.
//
// This test lives downstream of the redeem-happy suite; it reuses the
// same reserve → confirm → issue fixture but records redemption by
// hashing the plaintext token client-side (simulating what the
// push-back worker does in production) and passing the hex via
// scan_code_hash instead of redemption_token.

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
import { createHash, randomUUID } from "crypto";

describe("Redeem via scan_code_hash (pushback flow)", () => {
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

  test("pushback path: scan_code_hash is preferred over redemption_token", async () => {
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

    // Pre-compute the hash the way scanner-ingest does.
    const scanCodeHash = createHash("sha256").update(String(token)).digest("hex");

    const scannerId = randomUUID();
    const res = await call<any>(rig!.fulfillmentClient, "recordRedemption", {
      ctx: { ...baseCtx, idempotency_key: `record_redemption:${orderId}:1` },
      // Deliberately leave redemption_token empty — the push-back worker
      // never has the plaintext. scan_code_hash carries the lookup key.
      scan_code_hash: scanCodeHash,
      scanner_id: scannerId,
      event_id: ev.eventId,
    });
    expect(res.wasAlreadyRedeemed ?? res.was_already_redeemed).toBe(false);

    // The audit row should still exist exactly once — same partial
    // unique index guarantee as the plaintext path.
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

  test("scan_code_hash mismatch returns NOT_FOUND", async () => {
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
    await call(rig!.fulfillmentClient, "issueTickets", {
      ctx: { ...baseCtx, idempotency_key: `issue_tickets:${orderId}:1` },
      order_id: orderId,
      ticket_payload: { fields: { buyer_id: { string_value: buyerId } } },
    });

    // Completely fabricated hash. Should NOT match any stored ticket.
    const bogusHash = createHash("sha256").update("not-a-real-token").digest("hex");

    await expect(
      call(rig!.fulfillmentClient, "recordRedemption", {
        ctx: { ...baseCtx, idempotency_key: `record_redemption:${orderId}:bad` },
        scan_code_hash: bogusHash,
        scanner_id: randomUUID(),
        event_id: ev.eventId,
      })
    ).rejects.toThrow(/ticket not found|NOT_FOUND/i);
  });
});
