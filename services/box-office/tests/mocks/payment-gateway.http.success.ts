// In-process mock of payment-gateway's HTTP surface. payment-gateway is
// REST-only in this monorepo (no .proto exists), so this is a Hono app
// served via Bun.serve bound to 127.0.0.1:0 instead of a gRPC server.
//
// Endpoints:
//   POST /v1/payment_intents               create intent
//   POST /v1/refunds                       create refund
//   GET  /v1/payment_intents/:id           fetch intent (used by poller)
//   POST /v1/payment_intents/:id/__test__/complete
//                                          drives a synthetic webhook
//                                          back to box-office at the URL
//                                          provided in the request body
//                                          (used by e2e + integration
//                                          tests)
//
// Idempotency:
// Tracked via the `Idempotency-Key` header. The same header value
// returns the originally-stored response verbatim. This mirrors how
// stripe-style gateways behave.
//
// The mock records every inbound request into a `calls` array on the
// returned handle so tests can assert headers, bodies, and call counts.

import { Hono } from "hono";
import { signTimestampedBody } from "../../src/lib/utils/hmac";

export interface PaymentMockCall {
  method: string;
  path: string;
  idempotencyKey?: string;
  body: unknown;
}

export interface PaymentMockHandle {
  port: number;
  baseUrl: string;
  calls: PaymentMockCall[];
  /** Stop the underlying Bun.serve instance. */
  stop: () => Promise<void>;
}

interface StoredIntent {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  buyer_email: string;
  status: "requires_action" | "pending" | "succeeded" | "failed";
  hosted_url: string;
}

export interface PaymentSuccessMockOptions {
  /** Webhook secret used by /__test__/complete to sign the synthesized
   *  webhook delivery. Must match box-office's PAYMENT_GATEWAY_WEBHOOK_SECRET. */
  webhookSecret?: string;
}

export async function startPaymentGatewaySuccessMock(
  opts: PaymentSuccessMockOptions = {},
): Promise<PaymentMockHandle> {
  const app = new Hono();
  const calls: PaymentMockCall[] = [];

  // intent_id → stored intent.
  const intents = new Map<string, StoredIntent>();
  // idempotency-key → stored response payload (for create-intent + refund).
  const idemStore = new Map<string, unknown>();
  // monotonic counter for synthesized webhook provider_seq.
  let webhookSeq = 0;

  function record(method: string, path: string, idem: string | undefined, body: unknown) {
    calls.push({ method, path, idempotencyKey: idem, body });
  }

  app.post("/v1/payment_intents", async (c) => {
    const idem = c.req.header("idempotency-key") ?? undefined;
    const body = await c.req.json().catch(() => ({}));
    record("POST", "/v1/payment_intents", idem, body);
    if (idem && idemStore.has(idem)) {
      return c.json(idemStore.get(idem) as object, 200);
    }
    const id = `pi_mock_${intents.size + 1}`;
    const stored: StoredIntent = {
      id,
      order_id: body.order_id ?? "",
      amount: body.amount ?? 0,
      currency: body.currency ?? "USD",
      buyer_email: body.buyer_email ?? "",
      status: "pending",
      hosted_url: `http://127.0.0.1:${currentPort}/v1/payment_intents/${id}`,
    };
    intents.set(id, stored);
    const resp = { id, status: stored.status, hosted_url: stored.hosted_url };
    if (idem) idemStore.set(idem, resp);
    return c.json(resp, 200);
  });

  app.get("/v1/payment_intents/:id", (c) => {
    const id = c.req.param("id");
    record("GET", `/v1/payment_intents/${id}`, undefined, null);
    const stored = intents.get(id);
    if (!stored) return c.json({ error: "not_found" }, 404);
    return c.json(
      { id: stored.id, status: stored.status, hosted_url: stored.hosted_url },
      200,
    );
  });

  app.post("/v1/refunds", async (c) => {
    const idem = c.req.header("idempotency-key") ?? undefined;
    const body = await c.req.json().catch(() => ({}));
    record("POST", "/v1/refunds", idem, body);
    if (idem && idemStore.has(idem)) {
      return c.json(idemStore.get(idem) as object, 200);
    }
    const intentId = body.payment_intent_id ?? "";
    const resp = { id: `re_${intentId}`, status: "succeeded" };
    if (idem) idemStore.set(idem, resp);
    return c.json(resp, 200);
  });

  // Test-only endpoint: drives a synthetic payment_intent.succeeded
  // webhook back to a callback URL the test passes in. Used by both
  // integration tests and the cross-service e2e tests, where the e2e
  // POSTs to `${order.paymentUrl}/__test__/complete` and expects this
  // mock to fire the webhook back to box-office.
  app.post("/v1/payment_intents/:id/__test__/complete", async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => ({}));
    record("POST", `/v1/payment_intents/${id}/__test__/complete`, undefined, body);
    const stored = intents.get(id);
    if (!stored) return c.json({ error: "not_found" }, 404);
    stored.status = "succeeded";

    const callbackUrl: string | undefined = body.callback_url;
    const secret: string | undefined = opts.webhookSecret;
    if (callbackUrl && secret) {
      webhookSeq += 1;
      const payload = JSON.stringify({
        type: "payment_intent.succeeded",
        data: { id, provider_seq: webhookSeq },
        provider_seq: webhookSeq,
      });
      const ts = Math.floor(Date.now() / 1000);
      const signature = signTimestampedBody(payload, ts, secret);
      // Fire-and-forget; tests await on the order state, not on this fetch.
      await fetch(callbackUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-payment-timestamp": String(ts),
          "x-payment-signature": signature,
          "x-delivery-id": `mock-${id}-${webhookSeq}`,
        },
        body: payload,
      }).catch(() => {});
    }
    return c.json({ ok: true, status: stored.status }, 200);
  });

  let currentPort = 0;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: app.fetch,
  });
  currentPort = (server as unknown as { port: number }).port;

  return {
    port: currentPort,
    baseUrl: `http://127.0.0.1:${currentPort}`,
    calls,
    stop: async () => {
      server.stop(true);
    },
  };
}
