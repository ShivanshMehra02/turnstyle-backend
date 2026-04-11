// Integration: 5xx retry, eventual recovery on a later attempt.
//
// Receive-side analogue of the post-bootstrap prompt's
// `charge-provider-5xx.integration.test.ts`. The existing
// webhook-delivery.test.ts already covers "5xx triggers a retry"; this
// test additionally pins the recovery path: after two 503s the third
// attempt returns 200, the worker marks the row `delivered`,
// attempt_count is 3, and BullMQ stops retrying.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { withSystem, withOwner, closeDb } from "@/db";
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
  timeoutMs = 30_000,
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("waitFor timed out");
}

describe("webhook delivery: retry then recover", () => {
  test("503, 503, 200 → delivered after 3 attempts", async () => {
    mock.reset();
    mock.setStatusSequence([503, 503, 200]);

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
            data: { object: { id: "pi_recover" } },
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
    expect(final?.attemptCount).toBe(3);
    expect(mock.received.length).toBe(3);
    // The successful third attempt is the only one whose response was
    // recorded as 200; the failing ones came back via the worker as
    // forced retries.
    expect(final?.lastResponseStatus).toBe(200);
  }, 60_000);
});
