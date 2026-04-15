// Integration: outbound webhook delivery worker against real Postgres
// + Redis. Drives the worker against the box-office mock counterparty
// (`tests/mocks/box-office.http.webhooks.ts`) and asserts that the
// happy path delivers a signed request, that 5xx triggers a retry, and
// that 4xx is treated as permanent.
//
// The mock is the same in-process Bun.serve listener that used to be
// inlined here — extracted so the failure-path tests can reuse it.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { withSystem, withOwner, closeDb } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema/webhooks";
import { verifyWebhook } from "@/lib/hmac";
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
        secret: "whsec_integration_test",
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

async function waitFor(predicate: () => boolean, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("waitFor timed out");
}

describe("webhook delivery worker", () => {
  test("delivers a signed request on success", async () => {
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
            data: { object: { id: "pi_x" } },
          },
        })
        .returning({ id: webhookDeliveries.id });
      return r[0]!.id;
    });
    await enqueueWebhook(id);

    await waitFor(() => mock.received.length >= 1);
    const r = mock.received[0]!;
    expect(r.headers["x-payments-signature"]).toBeDefined();
    expect(
      verifyWebhook(
        "whsec_integration_test",
        r.headers["x-payments-signature"]!,
        r.body,
      ),
    ).toBe(true);

    const final = await withSystem(async (tx) =>
      (
        await tx
          .select({ status: webhookDeliveries.status })
          .from(webhookDeliveries)
          .where(eq(webhookDeliveries.id, id))
          .limit(1)
      )[0],
    );
    expect(final?.status).toBe("delivered");
  });

  test("5xx retries", async () => {
    mock.reset();
    // Default for the success mock is 200; flip it for this test only.
    // We use a long-lived sequence so every retry attempt also gets 500.
    mock.setStatusSequence([500, 500, 500, 500, 500, 500]);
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
            data: { object: { id: "pi_y" } },
          },
        })
        .returning({ id: webhookDeliveries.id });
      return r[0]!.id;
    });
    await enqueueWebhook(id);

    await waitFor(() => mock.received.length >= 2, 15_000);
    expect(mock.received.length).toBeGreaterThanOrEqual(2);
  }, 20_000);

  test("4xx is permanent (no retry)", async () => {
    mock.reset();
    mock.setNextStatus(400);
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
            data: { object: { id: "pi_z" } },
          },
        })
        .returning({ id: webhookDeliveries.id });
      return r[0]!.id;
    });
    await enqueueWebhook(id);

    await waitFor(() => mock.received.length >= 1);
    // Give the worker a moment to settle the row.
    await new Promise((r) => setTimeout(r, 500));
    const final = await withSystem(async (tx) =>
      (
        await tx
          .select({ status: webhookDeliveries.status })
          .from(webhookDeliveries)
          .where(eq(webhookDeliveries.id, id))
          .limit(1)
      )[0],
    );
    expect(final?.status).toBe("dead");
    // No retries beyond the first attempt.
    expect(mock.received.length).toBe(1);
  });
});
