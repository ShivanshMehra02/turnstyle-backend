// Cross-buyer 404 guarantee. An order belongs to exactly one buyer; a
// different buyer's JWT MUST get a 404 (not 403 — we don't leak that
// the order exists) on every buyer-scoped /orders/:id surface.
//
// The buyer-scope helper (http/utils/buyerScope.ts) does the owner-pool
// lookup with an explicit `buyer_id` filter. If the row doesn't match
// we return null → handler returns 404. This test pins that invariant.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL.

import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { Hono } from "hono";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import { buildApp } from "../../src/http/app";
import { makeDevToken } from "../../src/lib/auth/jwt";
import { createOrder } from "../../src/db/queries/orders";
import { withOwner, withTenant } from "../../src/db";
import {
  TENANT_A,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";
import { buildSagaRig, type SagaRig } from "../helpers/mockSaga";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

const BUYER_A_ID = BUYER_DEMO; // reuses the seeded demo buyer
const BUYER_A_AUTH = "auth|buyer-a";
const BUYER_B_ID = "55555555-5555-5555-5555-aaaaaaaaaaaa";
const BUYER_B_AUTH = "auth|buyer-b";

const fakeQueue: Queue = {
  add: async () => ({ id: "fake" }) as never,
  close: async () => {},
} as unknown as Queue;

async function seedBuyers(): Promise<void> {
  await withOwner(async (tx) => {
    await tx.execute(sql`
      INSERT INTO buyers (id, email, display_name, auth_id, version)
      VALUES
        (${BUYER_A_ID}, 'a@example.com', 'Buyer A', ${BUYER_A_AUTH}, 1),
        (${BUYER_B_ID}, 'b@example.com', 'Buyer B', ${BUYER_B_AUTH}, 1)
      ON CONFLICT (id) DO UPDATE SET auth_id = EXCLUDED.auth_id
    `);
  });
}

describe.if(hasDb)("buyer-scoped order endpoints — cross-buyer 404", () => {
  let rig: SagaRig;
  let app: Hono;
  let tokenA: string;
  let tokenB: string;

  beforeEach(async () => {
    await resetTestState();
    await seedBuyers();
    rig = await buildSagaRig({ fulfillment: "success", payment: "success" });
    app = buildApp({
      saga: rig.saga,
      fulfillment: rig.fulfillment as never,
      paymentWebhookQueue: fakeQueue,
    });
    tokenA = makeDevToken({
      tenantId: TENANT_A,
      userId: BUYER_A_AUTH,
      buyerId: BUYER_A_ID,
    });
    tokenB = makeDevToken({
      tenantId: TENANT_A,
      userId: BUYER_B_AUTH,
      buyerId: BUYER_B_ID,
    });
  });

  afterEach(async () => {
    await rig.stop();
  });

  test("Buyer B cannot read Buyer A's order (404, not 403)", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_A_ID,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    const resA = await app.request(`/v1/orders/${order.id}`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(resA.status).toBe(200);

    const resB = await app.request(`/v1/orders/${order.id}`, {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(resB.status).toBe(404);
  });

  test("Buyer B cannot pay / cancel / refund / read saga-events of Buyer A's order", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_A_ID,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    const authB = { authorization: `Bearer ${tokenB}` };

    expect(
      (await app.request(`/v1/orders/${order.id}/pay`, { method: "POST", headers: authB })).status,
    ).toBe(404);
    expect(
      (await app.request(`/v1/orders/${order.id}/cancel`, { method: "POST", headers: authB })).status,
    ).toBe(404);
    expect(
      (await app.request(`/v1/orders/${order.id}/refund`, { method: "POST", headers: authB })).status,
    ).toBe(404);
    expect(
      (await app.request(`/v1/orders/${order.id}/saga-events`, { headers: authB })).status,
    ).toBe(404);
    expect(
      (await app.request(`/v1/orders/${order.id}/tickets`, { headers: authB })).status,
    ).toBe(404);
  });
});

if (!hasDb) {
  test.skip("buyer-order-scope skipped — set DATABASE_URL to enable", () => {});
}
