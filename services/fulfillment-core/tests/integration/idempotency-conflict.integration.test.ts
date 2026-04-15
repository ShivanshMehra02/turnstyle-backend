// Idempotency conflict: replaying the same key with a different request
// body must return gRPC ALREADY_EXISTS, not the cached response.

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
import * as grpc from "@grpc/grpc-js";

describe("Idempotency conflict (same key, different body)", () => {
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

  test("replay with same key and same body returns was_already_issued=true", async () => {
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

    // Reserve + confirm holds first
    await call(rig!.fulfillmentClient, "reserveHolds", {
      ctx: { ...baseCtx, idempotency_key: `reserve_holds:${orderId}:1` },
      order_id: orderId,
      event_id: ev.eventId,
      ttl_seconds: 60,
      items: [{ tier_id: ev.gaTierId, ga: { quantity: 2 } }],
    });
    await call(rig!.fulfillmentClient, "confirmHolds", {
      ctx: { ...baseCtx, idempotency_key: `confirm_holds:${orderId}:1` },
      order_id: orderId,
    });

    const issueReq = {
      ctx: { ...baseCtx, idempotency_key: `issue_tickets:${orderId}:1` },
      order_id: orderId,
      ticket_payload: { fields: { buyer_id: { string_value: buyerId } } },
    };

    const first = await call<any>(rig!.fulfillmentClient, "issueTickets", issueReq);
    expect(first.wasAlreadyIssued ?? first.was_already_issued).toBe(false);

    // Same key, same body → replay
    const replay = await call<any>(rig!.fulfillmentClient, "issueTickets", issueReq);
    expect(replay.wasAlreadyIssued ?? replay.was_already_issued).toBe(true);
  });

  test("replay with same key but different body returns ALREADY_EXISTS", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const buyerId = randomUUID();
    await seedBuyer(buyerId, "buyer@example.com");
    const orderId = randomUUID();
    const differentOrderId = randomUUID();
    const baseCtx = {
      tenant_id: TENANT_A,
      actor_id: buyerId,
      correlation_id: randomUUID(),
    };

    // Reserve + confirm for the first order
    await call(rig!.fulfillmentClient, "reserveHolds", {
      ctx: { ...baseCtx, idempotency_key: `reserve_holds:${orderId}:1` },
      order_id: orderId,
      event_id: ev.eventId,
      ttl_seconds: 60,
      items: [{ tier_id: ev.gaTierId, ga: { quantity: 2 } }],
    });
    await call(rig!.fulfillmentClient, "confirmHolds", {
      ctx: { ...baseCtx, idempotency_key: `confirm_holds:${orderId}:1` },
      order_id: orderId,
    });

    const idempotencyKey = `issue_tickets:${orderId}:1`;

    // First call succeeds
    const first = await call<any>(rig!.fulfillmentClient, "issueTickets", {
      ctx: { ...baseCtx, idempotency_key: idempotencyKey },
      order_id: orderId,
      ticket_payload: { fields: { buyer_id: { string_value: buyerId } } },
    });
    expect(first.wasAlreadyIssued ?? first.was_already_issued).toBe(false);

    // Same key but different order_id → ALREADY_EXISTS
    try {
      await call(rig!.fulfillmentClient, "issueTickets", {
        ctx: { ...baseCtx, idempotency_key: idempotencyKey },
        order_id: differentOrderId,
        ticket_payload: { fields: { buyer_id: { string_value: buyerId } } },
      });
      fail("Expected ALREADY_EXISTS error");
    } catch (err: any) {
      expect(err.code).toBe(grpc.status.ALREADY_EXISTS);
      expect(err.message ?? err.details).toContain("different request body");
    }

    // Verify no extra tickets were inserted
    const rows = await queryAsOwner<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM tickets WHERE order_id = $1`,
      [orderId]
    );
    expect(rows[0]!.n).toBe(2);
  });
});
