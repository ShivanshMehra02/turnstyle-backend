// Failure twin of payment-gateway.http.success.ts. Same Hono surface,
// same Bun.serve binding, same call-recording — but POST /v1/payment_intents
// returns a configurable failure status by default. Used by the
// order-payment-failed integration test (decline 402) and the
// payment-gateway-down test (503).
//
// PaymentGatewayError in the saga keys off the numeric `.status`, so
// 402 maps to "terminal failure → mark order payment_failed and release
// holds" while 5xx maps to "retryable → leave the order alone for the
// retry/poller path".

import { Hono } from "hono";

export type PaymentFailureMode = "decline-402" | "down-503" | "internal-500";

export interface PaymentFailureMockHandle {
  port: number;
  baseUrl: string;
  calls: Array<{ method: string; path: string; body: unknown }>;
  stop: () => Promise<void>;
}

export interface PaymentFailureMockOptions {
  /** Default mode for POST /v1/payment_intents. Defaults to decline-402. */
  createIntentMode?: PaymentFailureMode;
  /** Default mode for POST /v1/refunds. Defaults to ok (refunds usually
   *  succeed even when the original charge declined). */
  refundMode?: PaymentFailureMode | "ok";
}

function statusFor(m: PaymentFailureMode): 402 | 500 | 503 {
  switch (m) {
    case "decline-402":
      return 402;
    case "down-503":
      return 503;
    case "internal-500":
      return 500;
  }
}

export async function startPaymentGatewayFailureMock(
  opts: PaymentFailureMockOptions = {},
): Promise<PaymentFailureMockHandle> {
  const app = new Hono();
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const createMode = opts.createIntentMode ?? "decline-402";
  const refundMode = opts.refundMode ?? "ok";

  app.post("/v1/payment_intents", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    calls.push({ method: "POST", path: "/v1/payment_intents", body });
    return c.json({ error: `mock failure: ${createMode}` }, statusFor(createMode));
  });

  app.post("/v1/refunds", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    calls.push({ method: "POST", path: "/v1/refunds", body });
    if (refundMode === "ok") {
      return c.json(
        { id: `re_${(body as any).payment_intent_id ?? "unknown"}`, status: "succeeded" },
        200,
      );
    }
    return c.json({ error: `mock failure: ${refundMode}` }, statusFor(refundMode));
  });

  app.get("/v1/payment_intents/:id", (c) => {
    const id = c.req.param("id");
    calls.push({ method: "GET", path: `/v1/payment_intents/${id}`, body: null });
    return c.json({ id, status: "failed", hosted_url: "" }, 200);
  });

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: app.fetch,
  });
  const port = (server as unknown as { port: number }).port;

  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    calls,
    stop: async () => {
      server.stop(true);
    },
  };
}
