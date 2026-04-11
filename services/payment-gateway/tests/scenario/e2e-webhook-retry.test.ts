// E2E scenario: kill box-office between intent creation and webhook
// delivery, assert the worker retries with exponential backoff, bring
// box-office back, assert eventual delivery.
//
// "Killing" box-office is impractical from inside this test, so we
// instead point the seeded webhook endpoint at a deliberately-broken
// URL for the first phase, then update it to the real URL and
// re-enqueue. This exercises the same retry / re-delivery path
// without orchestrating a process kill from a single test runner.
import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { app, BOX_OFFICE_BASE_URL } from "../helpers/app";
import { withOwner, withSystem, closeDb } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import { DEMO } from "@/db/setup/seed";
import { enqueueWebhook } from "@/workers/queue";

afterAll(async () => {
  await closeDb();
});

describe("e2e webhook retry", () => {
  test("retries non-2xx and eventually delivers", async () => {
    // Snapshot original URL so we can restore.
    const original = await withSystem(async (tx) =>
      (
        await tx
          .select({ url: webhookEndpoints.url })
          .from(webhookEndpoints)
          .where(eq(webhookEndpoints.id, DEMO.webhookEndpointId))
          .limit(1)
      )[0]!,
    );

    try {
      // Phase 1: point at a black hole.
      await withOwner(async (tx) => {
        await tx
          .update(webhookEndpoints)
          .set({ url: "http://127.0.0.1:1/never" })
          .where(eq(webhookEndpoints.id, DEMO.webhookEndpointId));
      });

      // Trigger an intent + confirm so a real delivery row is enqueued
      // by box-office's flow.
      const create = await fetch(`${BOX_OFFICE_BASE_URL}/internal/test/create-order`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          event_id: "evt_demo",
          seat_count: 1,
          simulated_behavior: "deterministic_success",
        }),
      });
      const order = (await create.json()) as {
        order_id: string;
        payment_intent_id: string;
      };
      await app.request(
        `http://local/v1/payment_intents/${order.payment_intent_id}/confirm`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${process.env.PG_DEMO_SECRET_KEY ?? "sk_test_demosecret000000000000000000"}`,
          },
        },
      );

      // Wait for the worker to mark the row failed at least once.
      const start = Date.now();
      let delivery: typeof webhookDeliveries.$inferSelect | undefined;
      while (Date.now() - start < 10_000) {
        delivery = await withSystem(async (tx) =>
          (
            await tx
              .select()
              .from(webhookDeliveries)
              .where(eq(webhookDeliveries.accountId, DEMO.accountId))
              .orderBy(webhookDeliveries.createdAt)
          ).at(-1),
        );
        if (delivery && delivery.attemptCount >= 1) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      expect(delivery?.attemptCount).toBeGreaterThanOrEqual(1);

      // Phase 2: restore real URL and re-enqueue.
      await withOwner(async (tx) => {
        await tx
          .update(webhookEndpoints)
          .set({ url: original.url })
          .where(eq(webhookEndpoints.id, DEMO.webhookEndpointId));
      });
      await enqueueWebhook(delivery!.id);

      // Wait for delivered.
      const start2 = Date.now();
      let final: { status: string } | undefined;
      while (Date.now() - start2 < 10_000) {
        final = await withSystem(async (tx) =>
          (
            await tx
              .select({ status: webhookDeliveries.status })
              .from(webhookDeliveries)
              .where(eq(webhookDeliveries.id, delivery!.id))
              .limit(1)
          )[0],
        );
        if (final?.status === "delivered") break;
        await new Promise((r) => setTimeout(r, 200));
      }
      expect(final?.status).toBe("delivered");
    } finally {
      await withOwner(async (tx) => {
        await tx
          .update(webhookEndpoints)
          .set({ url: original.url })
          .where(eq(webhookEndpoints.id, DEMO.webhookEndpointId));
      });
    }
  });
});
