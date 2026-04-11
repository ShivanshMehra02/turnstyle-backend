// E2E scenario: full order through checkout success against a running
// box-office. Asserts that box-office's saga advances after the gateway
// fires its `payment_intent.succeeded` webhook.
//
// Requires the root docker-compose stack to be up (postgres, redis,
// box-office, payment-gateway, plus the supporting services). The test
// is intentionally not gated — per the shared preamble, scenario tests
// are not allowed to skip.
import { afterAll, describe, expect, test } from "bun:test";
import { app, BOX_OFFICE_BASE_URL } from "../helpers/app";
import { closeDb } from "@/db";

afterAll(async () => {
  await closeDb();
});

async function waitForOrderState(
  orderId: string,
  expected: string,
  timeoutMs = 15_000,
): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${BOX_OFFICE_BASE_URL}/internal/orders/${orderId}`);
    if (res.ok) {
      const j = (await res.json()) as { status: string };
      if (j.status === expected) return j.status;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`order ${orderId} did not reach ${expected}`);
}

describe("e2e order payment success", () => {
  test("box-office saga advances on payment_intent.succeeded", async () => {
    // 1. Box-office places a hold + creates an order. Box-office in turn
    //    calls payment-gateway's POST /v1/payment_intents.
    const create = await fetch(`${BOX_OFFICE_BASE_URL}/internal/test/create-order`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        event_id: "evt_demo",
        seat_count: 1,
        simulated_behavior: "deterministic_success",
      }),
    });
    expect(create.ok).toBe(true);
    const order = (await create.json()) as { order_id: string; payment_intent_id: string };

    // 2. Drive the gateway-side confirm endpoint (stand-in for the
    //    buyer submitting the hosted page).
    const confirm = await app.request(
      `http://local/v1/payment_intents/${order.payment_intent_id}/confirm`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.PG_DEMO_SECRET_KEY ?? "sk_test_demosecret000000000000000000"}`,
          "content-type": "application/json",
        },
      },
    );
    expect(confirm.status).toBe(200);

    // 3. The webhook delivery worker fires the signed webhook to box-office.
    //    Box-office's receiver advances the order saga.
    const finalStatus = await waitForOrderState(order.order_id, "paid");
    expect(finalStatus).toBe("paid");
  });
});
