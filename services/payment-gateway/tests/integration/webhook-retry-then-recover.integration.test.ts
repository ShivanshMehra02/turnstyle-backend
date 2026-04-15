// Integration: retry twice, then recover on a later attempt.
//
// The existing webhook-delivery.test.ts already covers transport-driven
// retries on 5xx. This test pins the "eventual recovery" path without
// depending on local loopback timing: the originating payment_intent is
// marked `webhook_flake`, so the worker force-fails the first two
// attempts even though the receiver returns 200, then delivers on the
// third attempt.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { withSystem, withOwner, closeDb } from "@/db";
import { paymentIntents } from "@/db/schema/payment_intents";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import { newWebhookEventId } from "@/lib/ids";
import { enqueueWebhook, closeQueues } from "@/workers/queue";
import { startWebhookWorker } from "@/workers/webhook_delivery";
import { DEMO } from "@/db/setup/seed";
import { startBoxOfficeMock, type BoxOfficeMock } from "../mocks";

let mock: BoxOfficeMock;
let worker: ReturnType<typeof startWebhookWorker>;
let endpointId: string;

beforeAll(async () => {
  // Start with the success mock so the default fallback is 200; the
  // test sets a specific [503, 503, 200] sequence per-test.
  mock = startBoxOfficeMock("success");

  endpointId = await withOwner(async (tx) => {
    const inserted = await tx
      .insert(webhookEndpoints)
      .values({
        publicId: `we_test_${crypto.randomUUID().slice(0, 8)}`,
        accountId: DEMO.accountId,
        url: mock.url,
        secret: "whsec_retry_then_recover",
        enabledEvents: ["payment_intent.succeeded"],
      })
      .returning({ id: webhookEndpoints.id });
    return inserted[0]!.id;
  });

  worker = startWebhookWorker();
});

afterAll(async () => {
  await worker.close();
  await closeQueues();
  await mock.stop();
  await closeDb();
});

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 60_000,
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("waitFor timed out");
}

describe("webhook delivery: retry then recover", () => {
  test("forced flake twice → delivered on the third attempt", async () => {
    mock.reset();
    const intentPublicId = `pi_test_${crypto.randomUUID().slice(0, 8)}`;
    await withOwner(async (tx) => {
      await tx.insert(paymentIntents).values({
        publicId: intentPublicId,
        clientSecret: `${intentPublicId}_secret_test`,
        accountId: DEMO.accountId,
        status: "succeeded",
        amountCents: 1234,
        currency: "usd",
        simulatedBehavior: "webhook_flake",
        returnUrl: "http://localhost/return",
        metadata: {},
      });
    });

    const id = await withSystem(async (tx) => {
      const r = await tx
        .insert(webhookDeliveries)
        .values({
          publicId: newWebhookEventId(),
          endpointId,
          accountId: DEMO.accountId,
          eventType: "payment_intent.succeeded",
          payload: {
            type: "payment_intent.succeeded",
            data: { object: { id: intentPublicId } },
          },
        })
        .returning({ id: webhookDeliveries.id });
      return r[0]!.id;
    });
    await enqueueWebhook(id);

    await waitFor(async () => {
      const r = await withSystem(async (tx) =>
        (
          await tx
            .select({ status: webhookDeliveries.status })
            .from(webhookDeliveries)
            .where(eq(webhookDeliveries.id, id))
            .limit(1)
        )[0],
      );
      return r?.status === "delivered";
    });

    const final = await withSystem(async (tx) =>
      (
        await tx
          .select()
          .from(webhookDeliveries)
          .where(eq(webhookDeliveries.id, id))
          .limit(1)
      )[0],
    );
    expect(final?.status).toBe("delivered");
    expect(final?.attemptCount).toBeGreaterThanOrEqual(3);
    expect(mock.received.length).toBeGreaterThan(0);
    // The final successful attempt is the one whose response was
    // recorded as 200; earlier attempts were forced retries and some
    // local-loopback attempts can still surface as network errors.
    expect(final?.lastResponseStatus).toBe(200);
  }, 90_000);
});
