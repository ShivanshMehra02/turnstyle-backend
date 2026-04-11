// ListAvailableSeats RPC happy path. Seeds a reserved-seat event with
// four seats, asserts the RPC returns all four in deterministic order,
// then takes a seat out of circulation (held) and asserts it drops out
// of the response.
//
// Box-office's /v1/events/:id/seats REST surface reads this RPC, so the
// assertions here mirror what that surface exposes to the e2e suite.

import {
  ensureDb,
  resetSchema,
  seedTenants,
  queryAsOwner,
  TENANT_A,
  TENANT_B,
} from "../helpers/db";
import { seedMixedEvent } from "../helpers/factories";
import { startTestServer, call, TestRig } from "../helpers/grpc";
import { randomUUID } from "crypto";

describe("ListAvailableSeats", () => {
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

  test("returns every available seat for the tenant in deterministic order", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A, { reservedSeatCount: 4 });

    const res = await call<any>(rig!.fulfillmentClient, "listAvailableSeats", {
      ctx: {
        tenant_id: TENANT_A,
        actor_id: "system:test",
        correlation_id: randomUUID(),
        idempotency_key: "",
      },
      event_id: ev.eventId,
      limit: 100,
    });

    const seats = res.seats ?? [];
    expect(seats.length).toBe(4);
    for (const s of seats) {
      expect(s.tierId ?? s.tier_id).toBe(ev.reservedTierId);
      expect(s.seatId ?? s.seat_id).toBeTruthy();
    }
    // Deterministic ordering: seat_label ascending. Factory seeds
    // labels A1..A4 with the same section id.
    const labels = seats.map((s: any) => s.seatLabel ?? s.seat_label);
    expect(labels).toEqual(["A1", "A2", "A3", "A4"]);
  });

  test("held seats drop out of the response", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A, { reservedSeatCount: 3 });

    // Flip one seat to held directly via the owner side door. The
    // RPC MUST filter it out even though it still has a row in
    // event_seats.
    const heldSeatId = ev.reservedSeatIds[0]!;
    await queryAsOwner(
      `UPDATE event_seats SET status='held' WHERE id = $1`,
      [heldSeatId]
    );

    const res = await call<any>(rig!.fulfillmentClient, "listAvailableSeats", {
      ctx: {
        tenant_id: TENANT_A,
        actor_id: "system:test",
        correlation_id: randomUUID(),
        idempotency_key: "",
      },
      event_id: ev.eventId,
      limit: 100,
    });

    const seats = res.seats ?? [];
    expect(seats.length).toBe(2);
    const ids = seats.map((s: any) => s.seatId ?? s.seat_id);
    expect(ids).not.toContain(heldSeatId);
  });

  test("cross-tenant lookup returns empty (RLS)", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A, { reservedSeatCount: 2 });

    // Same event, but ask under TENANT_B's scope. RLS should filter
    // every row out of the result — ListAvailableSeats must not be a
    // way to side-step tenant isolation.
    const res = await call<any>(rig!.fulfillmentClient, "listAvailableSeats", {
      ctx: {
        tenant_id: TENANT_B,
        actor_id: "system:test",
        correlation_id: randomUUID(),
        idempotency_key: "",
      },
      event_id: ev.eventId,
      limit: 100,
    });

    expect((res.seats ?? []).length).toBe(0);
  });

  test("tier_id filter narrows the result set", async () => {
    if (!available) return;
    const ev = await seedMixedEvent(TENANT_A, { reservedSeatCount: 2 });

    // Non-matching tier filter → zero rows.
    const bogus = randomUUID();
    const res = await call<any>(rig!.fulfillmentClient, "listAvailableSeats", {
      ctx: {
        tenant_id: TENANT_A,
        actor_id: "system:test",
        correlation_id: randomUUID(),
        idempotency_key: "",
      },
      event_id: ev.eventId,
      tier_id: bogus,
      limit: 100,
    });
    expect((res.seats ?? []).length).toBe(0);

    // Matching tier filter → all seats.
    const res2 = await call<any>(rig!.fulfillmentClient, "listAvailableSeats", {
      ctx: {
        tenant_id: TENANT_A,
        actor_id: "system:test",
        correlation_id: randomUUID(),
        idempotency_key: "",
      },
      event_id: ev.eventId,
      tier_id: ev.reservedTierId,
      limit: 100,
    });
    expect((res2.seats ?? []).length).toBe(2);
  });
});
