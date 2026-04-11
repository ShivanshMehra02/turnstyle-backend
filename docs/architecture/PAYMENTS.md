# Payments: Why `payment-gateway` Is a Real Service

`payment-gateway` is a real TypeScript service with its own database, its own API, and its own webhook delivery worker. It is not a mock, not a test double, and not a library inside `box-office`. This doc explains why.

## Decision: real service, not a mock

The cheap option is to make payments a function call inside `box-office`: no network, no signatures, no webhooks, no hosted page. That would be faster to build and shorter to read. We rejected it because it would also eliminate every interesting thing about payments from the interview:

* The real network boundary. `box-office` makes HTTP calls that can time out, return partial responses, or succeed without the caller hearing the response. A mock inside the same process hides all of this.
* The webhook. In any real payment integration the webhook — not the return URL, not the API response — is the source of truth. Mocks tend to skip the webhook entirely and reduce "payment succeeded" to a return value, which is both wrong in practice and invisible in the saga state machine.
* The hosted page. The hosted page + webhook shape is half of why Stripe Checkout integrations look the way they do. Eliminating it changes the shape of the saga.
* The signed-webhook verification path. HMAC signing, replay protection, and signature-mismatch handling are exactly the kind of details we want candidates to read and reason about.

Making `payment-gateway` a real service preserves all of this at the cost of ~600 LOC and a second database. It is worth it.

## Decision: Stripe Checkout shape (Shape A), not Stripe Elements (Shape B)

There are two common Stripe-shaped integration patterns, and we committed to one of them.

**Shape A — Stripe Checkout (what we use).** The backend creates a payment intent, the gateway returns a hosted URL, the buyer's browser is redirected to that URL, the gateway serves its own payment UI, the buyer submits, the gateway redirects the browser back to the merchant's return URL *and* fires a webhook to the merchant independently. The merchant trusts the webhook, not the return URL.

**Shape B — Stripe Elements.** The backend returns a `client_secret`, the merchant frontend embeds a card form provided by Stripe's JS SDK, the frontend calls the gateway directly with card details, and the merchant frontend sees the outcome in the browser. No hosted page, no redirect.

Shape B needs a real merchant frontend to be meaningful. Shape A works entirely from a backend, which is what we have. Shape A also gives us the authoritative-webhook story, the return-URL-racing-webhook story, and a natural place to exercise "pending_then_success" and "webhook flake" behaviours. Shape A wins on every axis we care about.

## Vendor boundary: `payment-gateway` knows nothing about Turnstyle

This is the hardest rule to hold and the most important one. `payment-gateway` has tables for `payment_intents`, `charges`, `webhook_endpoints`, `webhook_deliveries`, and `api_keys`. It has no table and no column for tenants, events, organizers, orders, or tickets. It does not import any package from `box-office`. It has no knowledge of what is being paid for.

This isolation is what makes it "real". When a candidate in round 1 reads `box-office`'s payment client and asks "what does the gateway know about our tenants?" the answer should be "nothing at all, here is the proof". If `payment-gateway` started carrying Turnstyle concepts the illusion collapses and the service stops being a useful teaching artifact.

Real production deployments of a shape like this would swap `payment-gateway` for Stripe by changing the base URL, the API key, and the webhook signing secret. That is three config values, not a rewrite.

## Simulated behaviours

Because backend-only testing is the point, the hosted page has a "completion type" dropdown and the intent-creation endpoint accepts a test header (`X-Turnstyle-Behaviour`) with these values:

* `deterministic_success` — accept, fire webhook immediately.
* `deterministic_failure` — decline, fire webhook immediately.
* `slow_success` — accept, fire webhook after a configurable delay.
* `pending_then_resolve` — accept, return `pending`, then resolve to success or failure after a delay (tests the 24h long-expiry + 5-min polling path).
* `webhook_flake` — accept, fire the webhook but fail delivery the first N times (tests the gateway's own webhook retry and the receiver's idempotency on the webhook handler).
* `random` (default) — pick one of the above weightedly.

All of these are local to `payment-gateway`. `box-office` has no knowledge of them, which matches how a real payment integration works: the merchant's code cannot tell the gateway "please simulate a flake"; the merchant's code only sees the symptoms.

## Endpoints

| Verb | Path | Purpose |
|---|---|---|
| POST | `/v1/payment_intents` | Server-to-server. Create an intent, get a hosted URL. |
| GET | `/hosted/{intent_id}` | Browser-facing. Serves the hosted HTML page. |
| POST | `/hosted/{intent_id}/submit` | Browser-facing. Form submission from the hosted page. Redirects to the merchant return URL. |
| GET | `/v1/payment_intents/{id}` | Server-to-server polling endpoint for the `pending` 24h flow. |
| POST | `/v1/refunds` | Server-to-server. |

Webhook delivery is driven by an outbound worker with retries and a DLQ. Every delivery is signed with HMAC using the per-endpoint signing secret and includes a replay-protection timestamp.

## What this service does not do

It does not store customer PII beyond what the hosted page needs for the duration of a session. It does not do fraud checks. It does not do 3DS. It does not do subscriptions. It does exactly enough to be a credible payment boundary for an order-placement saga, and no more.
