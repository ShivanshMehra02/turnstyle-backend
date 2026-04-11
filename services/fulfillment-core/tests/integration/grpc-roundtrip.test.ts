// gRPC over the wire: testServer + testClient. Walks
// ReserveHolds → ConfirmHolds → IssueTickets → ListTicketsForOrder
// and asserts the on-the-wire shapes. Then replays each mutating call
// with the same idempotency key and asserts `was_already_*=true`.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  seedBuyer,
  TENANT_A,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { startTestServer, call, TestRig } from "../helpers/grpc";
import { randomUUID } from "crypto";

describe("FulfillmentService gRPC roundtrip", () => {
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

  test("reserve → confirm → issue → list, plus idempotent replay", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const buyerId = randomUUID();
    await seedBuyer(buyerId, "buyer@example.com");
    const orderId = randomUUID();

    const baseCtx = {
      tenant_id: TENANT_A,
      // actor_id is the auth uid; auth.get_user_id() casts it to uuid.
      actor_id: buyerId,
      correlation_id: randomUUID(),
    };

    // ReserveHolds (mixed)
    const reserveReq = {
      ctx: { ...baseCtx, idempotency_key: `reserve:${orderId}:1` },
      order_id: orderId,
      event_id: ev.eventId,
      ttl_seconds: 60,
      items: [
        {
          tier_id: ev.reservedTierId,
          seats: { seat_ids: ev.reservedSeatIds.slice(0, 2) },
        },
        {
          tier_id: ev.gaTierId,
          ga: { quantity: 2 },
        },
      ],
    };
    const r1 = await call<any>(rig!.fulfillmentClient, "reserveHolds", reserveReq);
    expect(r1.holdIds?.length ?? r1.hold_ids?.length).toBe(2);
    expect(r1.wasAlreadyReserved ?? r1.was_already_reserved).toBe(false);

    // Replay with same idempotency key — same response, was_already_*=true.
    const r1Replay = await call<any>(rig!.fulfillmentClient, "reserveHolds", reserveReq);
    expect(r1Replay.wasAlreadyReserved ?? r1Replay.was_already_reserved).toBe(true);

    // ConfirmHolds
    const confirmReq = {
      ctx: { ...baseCtx, idempotency_key: `confirm:${orderId}:1` },
      order_id: orderId,
    };
    const c1 = await call<any>(rig!.fulfillmentClient, "confirmHolds", confirmReq);
    expect(c1.wasAlreadyConfirmed ?? c1.was_already_confirmed).toBe(false);
    const c1Replay = await call<any>(rig!.fulfillmentClient, "confirmHolds", confirmReq);
    expect(c1Replay.wasAlreadyConfirmed ?? c1Replay.was_already_confirmed).toBe(true);

    // IssueTickets
    const issueReq = {
      ctx: { ...baseCtx, idempotency_key: `issue:${orderId}:1` },
      order_id: orderId,
      ticket_payload: {
        fields: { buyer_id: { string_value: buyerId } },
      },
    };
    const i1 = await call<any>(rig!.fulfillmentClient, "issueTickets", issueReq);
    const tickets = i1.tickets ?? [];
    expect(tickets.length).toBe(4); // 2 reserved + 2 GA
    expect(i1.wasAlreadyIssued ?? i1.was_already_issued).toBe(false);
    const i1Replay = await call<any>(rig!.fulfillmentClient, "issueTickets", issueReq);
    expect(i1Replay.wasAlreadyIssued ?? i1Replay.was_already_issued).toBe(true);

    // ListTicketsForOrder
    const list = await call<any>(rig!.fulfillmentClient, "listTicketsForOrder", {
      ctx: baseCtx,
      order_id: orderId,
    });
    expect((list.tickets ?? []).length).toBe(4);
  });

  test("RLS: a different tenant cannot read another tenant's order", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const buyerId = randomUUID();
    await seedBuyer(buyerId, "buyer@example.com");
    const orderId = randomUUID();

    const ctxA = {
      tenant_id: TENANT_A,
      actor_id: buyerId,
      correlation_id: randomUUID(),
    };
    await call(rig!.fulfillmentClient, "reserveHolds", {
      ctx: { ...ctxA, idempotency_key: `reserve:${orderId}:1` },
      order_id: orderId,
      event_id: ev.eventId,
      ttl_seconds: 60,
      items: [{ tier_id: ev.gaTierId, ga: { quantity: 1 } }],
    });

    const ctxB = {
      tenant_id: "22222222-2222-2222-2222-222222222222",
      actor_id: "33333333-3333-3333-3333-333333333333",
      correlation_id: randomUUID(),
    };
    const stateForB = await call<any>(
      rig!.fulfillmentClient,
      "getOrderFulfillmentState",
      { ctx: ctxB, order_id: orderId }
    );
    expect((stateForB.holdIds ?? stateForB.hold_ids ?? []).length).toBe(0);
  });
});
