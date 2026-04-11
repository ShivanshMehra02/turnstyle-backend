// Webhook *client* helper. NOT a server. Builds a synthetic
// payment_intent.* webhook delivery, signs it with the timestamped HMAC
// scheme box-office expects, and POSTs it to the receiver. Used by:
//   - integration tests that want to drive the saga past
//     payment_succeeded without booting the success-mock's
//     /__test__/complete endpoint
//   - the webhook-out-of-order test, which needs to POST two deliveries
//     with non-monotonic provider_seq values
//
// Why this is a separate file rather than a method on the success mock:
// the prompt's mock-counterparty pattern says the webhook surface is a
// CLIENT (we're acting as payment-gateway dialing box-office's HTTP
// receiver), not a server. Keeping it in its own file makes that
// boundary explicit.

import { signTimestampedBody } from "../../src/lib/utils/hmac";

export interface SignAndPostArgs {
  /** Box-office base URL, e.g. http://127.0.0.1:3001. The function
   *  appends /webhooks/payment-gateway. */
  boxOfficeBaseUrl: string;
  /** Shared HMAC secret. Must match box-office's
   *  PAYMENT_GATEWAY_WEBHOOK_SECRET env var. */
  secret: string;
  /** payment_intent.succeeded | payment_intent.payment_failed | ... */
  eventType: string;
  /** Intent id the webhook refers to. */
  intentId: string;
  /** Optional monotonic sequence number for the version guard. */
  providerSeq?: number;
  /** Optional delivery id; defaults to a random one so duplicate posts
   *  are not deduped by the inbox. Pass a fixed value to test the
   *  inbox's idempotency on duplicate delivery_id. */
  deliveryId?: string;
  /** Optional override for the timestamp (seconds since epoch). Lets
   *  tests force a skewed delivery to assert HMAC rejection. */
  timestamp?: number;
}

export interface PostWebhookResult {
  status: number;
  body: unknown;
}

export async function signAndPostWebhook(args: SignAndPostArgs): Promise<PostWebhookResult> {
  const ts = args.timestamp ?? Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    type: args.eventType,
    data: { id: args.intentId, provider_seq: args.providerSeq ?? null },
    provider_seq: args.providerSeq ?? null,
  });
  const signature = signTimestampedBody(payload, ts, args.secret);
  const deliveryId =
    args.deliveryId ??
    `mock-${args.intentId}-${args.providerSeq ?? "x"}-${Math.random().toString(36).slice(2, 10)}`;

  const res = await fetch(`${args.boxOfficeBaseUrl}/webhooks/payment-gateway`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-payment-timestamp": String(ts),
      "x-payment-signature": signature,
      "x-delivery-id": deliveryId,
    },
    body: payload,
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not json */
  }
  return { status: res.status, body };
}
