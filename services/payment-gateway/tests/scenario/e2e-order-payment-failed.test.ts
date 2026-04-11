// E2E scenario: simulated payment failure → box-office runs the
// order-cancellation compensator (releases the hold, marks the order
// `payment_failed`).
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

describe("e2e order payment failed", () => {
  test("compensator runs on payment_intent.payment_failed", async () => {
    const create = await fetch(`${BOX_OFFICE_BASE_URL}/internal/test/create-order`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        event_id: "evt_demo",
        seat_count: 1,
        simulated_behavior: "deterministic_failure",
      }),
    });
    expect(create.ok).toBe(true);
    const order = (await create.json()) as { order_id: string; payment_intent_id: string };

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

    const finalStatus = await waitForOrderState(order.order_id, "payment_failed");
    expect(finalStatus).toBe("payment_failed");
  });
});
