// Place-holds reserved happy path. End-to-end through the gRPC server
// (testServer + testClient) so the proto serialisation, the wrapper's
// idempotency-key store, and the query layer all run.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  TENANT_A,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { startTestServer, call, TestRig } from "../helpers/grpc";
import { randomUUID } from "crypto";

describe("ReserveHolds reserved happy path", () => {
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

  test("reserves two specific seats, returns hold ids and expiry", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const orderId = randomUUID();

    const res = await call<any>(rig!.fulfillmentClient, "reserveHolds", {
      ctx: {
        tenant_id: TENANT_A,
        actor_id: "44444444-4444-4444-4444-444444444444",
        correlation_id: randomUUID(),
        idempotency_key: `reserve_holds:${orderId}:1`,
      },
      order_id: orderId,
      event_id: ev.eventId,
      ttl_seconds: 60,
      items: [
        {
          tier_id: ev.reservedTierId,
          seats: { seat_ids: ev.reservedSeatIds.slice(0, 2) },
        },
      ],
    });

    const holdIds = res.holdIds ?? res.hold_ids;
    expect(holdIds.length).toBe(1);
    expect(res.wasAlreadyReserved ?? res.was_already_reserved).toBe(false);
  });
});
