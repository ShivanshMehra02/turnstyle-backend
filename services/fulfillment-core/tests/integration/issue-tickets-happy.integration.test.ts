// IssueTickets happy path through the full reserve → confirm → issue
// chain over the gRPC wire. Asserts realistic ticket count for a
// mixed-tier order (2 reserved + 2 GA = 4 tickets).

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

describe("IssueTickets happy path", () => {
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

  test("issues one ticket per held seat / GA unit", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const buyerId = randomUUID();
    await seedBuyer(buyerId, "buyer@example.com");
    const orderId = randomUUID();
    const baseCtx = {
      tenant_id: TENANT_A,
      // actor_id is the auth uid; auth.get_user_id() casts it to uuid
      actor_id: buyerId,
      correlation_id: randomUUID(),
    };

    await call(rig!.fulfillmentClient, "reserveHolds", {
      ctx: { ...baseCtx, idempotency_key: `reserve_holds:${orderId}:1` },
      order_id: orderId,
      event_id: ev.eventId,
      ttl_seconds: 60,
      items: [
        {
          tier_id: ev.reservedTierId,
          seats: { seat_ids: ev.reservedSeatIds.slice(0, 2) },
        },
        { tier_id: ev.gaTierId, ga: { quantity: 2 } },
      ],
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
    const tickets = issued.tickets ?? [];
    expect(tickets.length).toBe(4);
    expect(issued.wasAlreadyIssued ?? issued.was_already_issued).toBe(false);
    for (const t of tickets) {
      expect(t.status).toBe("TICKET_VALID");
      expect(t.redemptionToken ?? t.redemption_token).toBeTruthy();
    }
  });
});
