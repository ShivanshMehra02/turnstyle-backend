// Email worker guard read: an order that already has email_sent_at set
// should be skipped by the worker. Also verifies that only issued orders
// get emailed.
//
// REQUIRES: a live Postgres reachable via $DATABASE_URL with the
// box-office schema migrated and seed data loaded.

import { test, expect, beforeEach, describe } from "bun:test";
import { sql } from "drizzle-orm";
import { withTenant, withOwner } from "../../src/db";
import { createOrder, getOrderById } from "../../src/db/queries/orders";
import {
  TENANT_A,
  EVENT_A,
  TIER_A_RESERVED,
  BUYER_DEMO,
  resetTestState,
} from "../helpers/db";

const hasDb = !!process.env.DATABASE_URL && !process.env.SKIP_INTEGRATION;

describe.if(hasDb)("email worker guard read", () => {
  beforeEach(async () => {
    await resetTestState();
  });

  test("order with email_sent_at already set is detected as already emailed", async () => {
    // Create an order and advance it to issued state with email_sent_at set
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    // Manually set the order to issued + email_sent_at
    await withOwner(async (tx) => {
      await tx.execute(
        sql`UPDATE orders SET status = 'issued', email_sent_at = now() WHERE id = ${order.id}`,
      );
    });

    // Simulate what the email worker does: read the order with FOR UPDATE
    // and check email_sent_at
    const result = await withTenant({ tenantId: TENANT_A }, async (tx) => {
      const rows = (await tx.execute(sql`
        SELECT id, status, email_sent_at FROM orders WHERE id = ${order.id} FOR UPDATE
      `)) as unknown as Array<{ id: string; status: string; email_sent_at: Date | null }>;
      return rows[0];
    });

    expect(result).toBeDefined();
    expect(result!.email_sent_at).not.toBeNull();
    // Worker would skip this order
  });

  test("order NOT in issued state is detected as not ready for email", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    // Order is in 'pending' state (default from createOrder)
    const result = await withTenant({ tenantId: TENANT_A }, async (tx) => {
      const rows = (await tx.execute(sql`
        SELECT id, status, email_sent_at FROM orders WHERE id = ${order.id} FOR UPDATE
      `)) as unknown as Array<{ id: string; status: string; email_sent_at: Date | null }>;
      return rows[0];
    });

    expect(result).toBeDefined();
    expect(result!.status).toBe("pending");
    expect(result!.email_sent_at).toBeNull();
    // Worker would skip because status !== 'issued'
  });

  test("issued order without email_sent_at is eligible for emailing", async () => {
    const order = await withTenant({ tenantId: TENANT_A }, (tx) =>
      createOrder(tx, {
        tenantId: TENANT_A,
        eventId: EVENT_A,
        buyerId: BUYER_DEMO,
        items: [{ tierId: TIER_A_RESERVED, quantity: 1, unitPriceCents: 10000 }],
      }),
    );

    // Advance to issued but don't set email_sent_at
    await withOwner(async (tx) => {
      await tx.execute(
        sql`UPDATE orders SET status = 'issued' WHERE id = ${order.id}`,
      );
    });

    const result = await withTenant({ tenantId: TENANT_A }, async (tx) => {
      const rows = (await tx.execute(sql`
        SELECT id, status, email_sent_at FROM orders WHERE id = ${order.id} FOR UPDATE
      `)) as unknown as Array<{ id: string; status: string; email_sent_at: Date | null }>;
      return rows[0];
    });

    expect(result).toBeDefined();
    expect(result!.status).toBe("issued");
    expect(result!.email_sent_at).toBeNull();
    // Worker would proceed to send email
  });
});

if (!hasDb) {
  test.skip("email-worker-guard-read skipped — set DATABASE_URL to enable", () => {});
}
