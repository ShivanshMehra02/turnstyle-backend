// Integration: same delivery enqueued twice → mock receives one POST.
//
// REST adaptation of the post-bootstrap prompt's
// `webhook-receiver-replay.integration.test.ts`. The prompt allows
// either "one forward" or "two forwards with the same body" depending
// on which the saga doc commits to. payment-gateway's worker reads
// `delivery.status` at the top of every job and returns early if it's
// `delivered` or `dead`, so the first delivery wins and the second
// enqueue is a no-op. This test pins that contract: the mock sees
// exactly one POST after the row has reached `delivered`, the replay
// enqueue does not bump attempt_count any further, and status stays at
// `delivered`.
//
// This is the wire-level cousin of the in-app idempotency-replay test
// in tests/integration/payment-intent-flow.test.ts.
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
  mock = startBoxOfficeMock("success");

  endpointId = await withOwner(async (tx) => {
    const inserted = await tx
      .insert(webhookEndpoints)
      .values({
        publicId: `we_test_${crypto.randomUUID().slice(0, 8)}`,
        accountId: DEMO.accountId,
        url: mock.url,
        secret: "whsec_replay",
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
  timeoutMs = 8_000,
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("waitFor timed out");
}

describe("webhook delivery: replay", () => {
  test("re-enqueueing a delivered row is a no-op at the receiver", async () => {
    mock.reset();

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
            data: { object: { id: "pi_replay" } },
          },
        })
        .returning({ id: webhookDeliveries.id });
      return r[0]!.id;
    });

    // First enqueue → delivered.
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
    expect(mock.received.length).toBe(1);
    const deliveredRow = await withSystem(async (tx) =>
      (
        await tx
          .select()
          .from(webhookDeliveries)
          .where(eq(webhookDeliveries.id, id))
          .limit(1)
      )[0],
    );
    expect(deliveredRow?.status).toBe("delivered");
    const attemptCountAtDelivery = deliveredRow?.attemptCount ?? 0;

    // Second enqueue of the SAME delivery row. The worker reads
    // delivery.status at the top of the job and returns early because
    // it's already 'delivered'.
    await enqueueWebhook(id);
    // Give the worker plenty of time to pick up the second job and
    // discard it. We can't easily wait on a "the no-op job ran"
    // signal, so we just sleep enough that any real fetch would have
    // landed in mock.received.
    await new Promise((r) => setTimeout(r, 1_500));

    expect(mock.received.length).toBe(1);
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
    expect(final?.attemptCount).toBe(attemptCountAtDelivery);
  }, 20_000);
});
