// Integration: box-office is down (every webhook attempt 5xx).
//
// REST adaptation of the post-bootstrap prompt's
// `webhook-box-office-down.integration.test.ts`. Drives the worker
// against `startBoxOfficeMock("failure")` (default 503), enqueues a
// single delivery, and asserts:
//
// - The worker retries up to MAX_ATTEMPTS (5, per src/workers/decide.ts).
// - webhook_deliveries.attempt_count reaches the cap.
// - webhook_deliveries.status ends as 'dead'.
// - The mock recorded ≥ MAX_ATTEMPTS requests, all with the SAME
//   x-payments-event-id (so we know retries reuse the original event id
//   rather than amplifying / minting a new one each time).
//
// BullMQ exponential backoff is base=1000ms, so 5 attempts take roughly
// 1+2+4+8 = 15s. The wait timeout is generous to absorb CI jitter.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { withSystem, withOwner, closeDb } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import { newWebhookEventId } from "@/lib/ids";
import { enqueueWebhook, closeQueues } from "@/workers/queue";
import { startWebhookWorker } from "@/workers/webhook_delivery";
import { MAX_ATTEMPTS } from "@/workers/decide";
import { DEMO } from "@/db/setup/seed";
import { startBoxOfficeMock, type BoxOfficeMock } from "../mocks";

let mock: BoxOfficeMock;
let worker: ReturnType<typeof startWebhookWorker>;
let endpointId: string;

beforeAll(async () => {
  mock = startBoxOfficeMock("failure");

  endpointId = await withOwner(async (tx) => {
    const inserted = await tx
      .insert(webhookEndpoints)
      .values({
        publicId: `we_test_${crypto.randomUUID().slice(0, 8)}`,
        accountId: DEMO.accountId,
        url: mock.url,
        secret: "whsec_box_office_down",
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

describe("webhook delivery: box-office down", () => {
  test("retries up to MAX_ATTEMPTS, marks dead, reuses event id", async () => {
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
            data: { object: { id: "pi_box_office_down" } },
          },
        })
        .returning({ id: webhookDeliveries.id });
      return r[0]!.id;
    });
    await enqueueWebhook(id);

    // Wait for the row to land in a terminal state (dead). Rather than
    // racing on mock.received.length, watch the row.
    await waitFor(async () => {
      const r = await withSystem(async (tx) =>
        (
          await tx
            .select({
              status: webhookDeliveries.status,
              attempt: webhookDeliveries.attemptCount,
            })
            .from(webhookDeliveries)
            .where(eq(webhookDeliveries.id, id))
            .limit(1)
        )[0],
      );
      return r?.status === "dead" && (r?.attempt ?? 0) >= MAX_ATTEMPTS;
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
    expect(final?.status).toBe("dead");
    expect(final?.attemptCount).toBeGreaterThanOrEqual(MAX_ATTEMPTS);

    // The mock saw at least MAX_ATTEMPTS requests; every one of them
    // carried the SAME event id (the delivery's publicId). This is the
    // wire-level invariant box-office relies on to dedupe.
    expect(mock.received.length).toBeGreaterThanOrEqual(MAX_ATTEMPTS);
    const eventIds = new Set(
      mock.received.map((r) => r.headers["x-payments-event-id"]),
    );
    expect(eventIds.size).toBe(1);
    expect(eventIds.has(final!.publicId)).toBe(true);
  }, 90_000);
});
