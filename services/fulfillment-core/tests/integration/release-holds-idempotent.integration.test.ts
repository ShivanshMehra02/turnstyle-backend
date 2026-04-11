// ReleaseHolds idempotency. Call ReleaseHolds twice with the same
// idempotency key — the second call must be a no-op (the wrapper
// returns the cached response with `was_already_released=true`) and
// the seats must remain `available` after both calls.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  TENANT_A,
  sequelize,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { startTestServer, call, TestRig } from "../helpers/grpc";
import { __unsafeBypassGuard } from "../../src/db";
import { randomUUID } from "crypto";

describe("ReleaseHolds idempotency", () => {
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

  test("calling release twice → second call no-op, seats stay available", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A);
    const orderId = randomUUID();
    const baseCtx = {
      tenant_id: TENANT_A,
      actor_id: "44444444-4444-4444-4444-444444444444",
      correlation_id: randomUUID(),
    };

    // Reserve a couple of seats first.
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
      ],
    });

    const releaseReq = {
      ctx: { ...baseCtx, idempotency_key: `release_holds:${orderId}:1` },
      order_id: orderId,
      hold_ids: [],
    };
    const r1 = await call<any>(rig!.fulfillmentClient, "releaseHolds", releaseReq);
    expect(r1.wasAlreadyReleased ?? r1.was_already_released).toBe(false);
    expect(r1.releasedCount ?? r1.released_count).toBeGreaterThan(0);

    // Replay with the same key — wrapper short-circuits, was_already_released=true.
    const r2 = await call<any>(rig!.fulfillmentClient, "releaseHolds", releaseReq);
    expect(r2.wasAlreadyReleased ?? r2.was_already_released).toBe(true);

    // Seats should be available again — and stay that way through the replay.
    const [rows] = await __unsafeBypassGuard(() =>
      sequelize.query(
        `SELECT status FROM event_seats WHERE id = ANY(ARRAY[:ids]::uuid[])`,
        { replacements: { ids: ev.reservedSeatIds.slice(0, 2) } }
      )
    );
    for (const row of rows as Array<{ status: string }>) {
      expect(row.status).toBe("available");
    }
  });
});
