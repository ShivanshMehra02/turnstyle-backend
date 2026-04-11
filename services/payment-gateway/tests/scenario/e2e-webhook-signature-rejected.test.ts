// E2E scenario: tamper with the webhook signature, assert box-office
// rejects it. We forge a delivery directly into box-office's webhook
// receiver endpoint with a bogus signature.
import { describe, expect, test } from "bun:test";
import { BOX_OFFICE_BASE_URL } from "../helpers/app";
import { signWebhook } from "@/lib/hmac";

describe("e2e webhook signature rejected", () => {
  test("box-office rejects mismatched signature", async () => {
    const body = JSON.stringify({
      id: "evt_test_forged",
      type: "payment_intent.succeeded",
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: "pi_test_forged",
          object: "payment_intent",
          status: "succeeded",
          amount: 1000,
          currency: "usd",
          metadata: {},
        },
      },
    });
    const ts = Math.floor(Date.now() / 1000);
    const wrong = signWebhook("not-the-real-secret", ts, body);

    const res = await fetch(
      `${BOX_OFFICE_BASE_URL}/internal/webhooks/payment-gateway`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-payments-signature": wrong,
          "x-payments-timestamp": String(ts),
        },
        body,
      },
    );
    // Box-office should reject — 400 or 401 are both acceptable for a
    // signature failure depending on the receiver's chosen shape.
    expect([400, 401, 403]).toContain(res.status);
  });
});
