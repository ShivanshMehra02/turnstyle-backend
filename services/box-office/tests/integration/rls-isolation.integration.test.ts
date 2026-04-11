// MANDATORY RLS-NEGATIVE TEST.
//
// Asserts that an order created under tenant A is invisible to a query
// run under tenant B's GUC, even though both queries hit the same
// physical table. If this test ever passes by accident under
// nucleus_owner, the role binding in withTenant has regressed.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL with the
// box-office schema migrated and seeded.

import { test, expect, beforeAll, describe } from "bun:test";
import { withTenant } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import {
  TENANT_A,
  TENANT_B,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  ensureTenantB,
  resetTestState,
} from "../helpers/db";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

describe.if(hasDb)("RLS isolation between tenants", () => {
  beforeAll(async () => {
    await ensureTenantB();
    await resetTestState();
  });

  test("tenant B cannot see tenant A's order", async () => {
    const created = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [
          { tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 },
        ],
      }),
    );
    expect(created.id).toBeDefined();

    // Same role (nucleus_services), different tenant GUC. RLS must hide it.
    const visibleToB = await withTenant({ tenantId: TENANT_B }, (tx) =>
      getOrderById(tx, created.id),
    );
    expect(visibleToB).toBeUndefined();

    // Sanity: tenant A still sees its own row.
    const visibleToA = await withTenant({ tenantId: TENANT_A }, (tx) =>
      getOrderById(tx, created.id),
    );
    expect(visibleToA?.id).toBe(created.id);
  });

  test("tenant B cannot insert an order claiming tenant A's id", async () => {
    // The withCheck clause on the orders policy must reject this.
    let threw = false;
    try {
      await withTenant({ tenantId: TENANT_B }, async (tx) => {
        await createOrder(tx, {
          tenantId: TENANT_A, // <-- lying about ownership
          eventId: EVENT_A,
          buyerId: BUYER_DEMO,
          items: [
            { tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 },
          ],
        });
      });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });
});

if (!hasDb) {
  test.skip("RLS isolation tests skipped — set DATABASE_URL to enable", () => {});
}
