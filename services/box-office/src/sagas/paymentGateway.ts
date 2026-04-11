// Thin REST client for payment-gateway. Plain class so the orchestrator
// can be constructed against a mock instance pointed at 127.0.0.1:<port>
// in integration tests (see tests/mocks/payment-gateway.http.success.ts).
//
// Errors propagate as PaymentGatewayError with a numeric `.status` so
// the saga can pattern-match retryable (5xx) vs terminal (4xx) just like
// it does with gRPC status codes.

export interface CreateIntentInput {
  orderId: string;
  amountCents: number;
  currency: string;
  buyerEmail: string;
  returnUrl?: string;
  idempotencyKey?: string;
}

export interface PaymentIntent {
  id: string;
  status: "requires_action" | "pending" | "succeeded" | "failed";
  hosted_url: string;
}

export interface RefundResult {
  id: string;
  status: string;
}

export class PaymentGatewayError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export class PaymentGatewayClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey?: string,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    const authHeaders: Record<string, string> = this.apiKey
      ? { authorization: `Bearer ${this.apiKey}` }
      : {};
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json", ...authHeaders, ...(headers ?? {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      throw new PaymentGatewayError(`payment-gateway ${path} ${res.status}`, res.status);
    }
    return (await res.json()) as T;
  }

  createIntent(input: CreateIntentInput): Promise<PaymentIntent> {
    return this.call<PaymentIntent>(
      "POST",
      "/v1/payment_intents",
      {
        amount_cents: input.amountCents,
        currency: input.currency,
        return_url: input.returnUrl ?? "http://localhost:3001/v1/orders/return",
        metadata: {
          order_id: input.orderId,
          buyer_email: input.buyerEmail,
        },
      },
      input.idempotencyKey ? { "idempotency-key": input.idempotencyKey } : undefined,
    );
  }

  refund(intentId: string, opts?: { amountCents?: number; idempotencyKey?: string }): Promise<RefundResult> {
    return this.call<RefundResult>(
      "POST",
      "/v1/refunds",
      {
        payment_intent_id: intentId,
        amount: opts?.amountCents,
      },
      opts?.idempotencyKey ? { "idempotency-key": opts.idempotencyKey } : undefined,
    );
  }

  getIntent(intentId: string): Promise<PaymentIntent> {
    return this.call<PaymentIntent>("GET", `/v1/payment_intents/${intentId}`);
  }
}
