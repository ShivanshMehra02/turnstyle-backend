// IssueTickets idempotency replay. The wrapper stores the full
// response keyed on (tenant_id, idempotency_key). A second call with
// the same key returns the SAME response with `was_already_issued=true`
// and does NOT insert a second batch of ticket rows.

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

describe("IssueTickets replay", () => {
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

  test("replay returns was_already_issued=true and inserts no second batch", async () => {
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
    expect((first.tickets ?? []).length).toBe(2);

    const replay = await call<any>(rig!.fulfillmentClient, "issueTickets", issueReq);
    expect(replay.wasAlreadyIssued ?? replay.was_already_issued).toBe(true);
    expect((replay.tickets ?? []).length).toBe(2);

    // Confirm the underlying table only has the original 2 tickets.
    // Owner side door — RLS would hide the rows from a bare
    // nucleus_services connection.
    const rows = await queryAsOwner<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM tickets WHERE order_id = $1`,
      [orderId]
    );
    expect(rows[0]!.n).toBe(2);
  });
});
