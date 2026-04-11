# payment-gateway

**Vendor boundary. Treat as a third-party service.** This service is the Turnstyle stand-in for Stripe. In a real deployment it would be replaced by actual Stripe with a base URL, an API key, and a webhook signing secret. No interview round asks candidates to read or modify this service's code.

## Why this is a real service and not a mock

See `backend/docs/architecture/PAYMENTS.md` for the full answer. Short version: making payments a real network boundary preserves the webhook semantics, the hosted-page + return-URL race, the HMAC signing story, and the "payment succeeded but our DB write failed" recovery path. A function-call mock inside `box-office` would erase all of them and with them most of what is interesting about the order saga.

## Shape

Stripe Checkout shape (Shape A): backend creates an intent, gateway returns a hosted URL, browser redirects to it, buyer submits, gateway redirects browser back to the merchant return URL **and** independently fires a signed webhook. The webhook is the source of truth. See `PAYMENTS.md` for why Shape A and not Elements.

## Endpoints

* `POST /v1/payment_intents` — server-to-server intent creation. Honours `Idempotency-Key`. Returns `client_secret` and `hosted_url`.
* `GET  /v1/payment_intents/{id}` — server-to-server retrieve / polling endpoint (used for the `pending_then_resolve` 24h flow).
* `POST /v1/payment_intents/{id}/confirm` — server-to-server confirm. Test affordance — runs the row's simulated behaviour synchronously and fires the corresponding webhook.
* `POST /v1/refunds` — server-to-server. Honours `Idempotency-Key`.
* `POST /v1/webhook_endpoints` — register a delivery URL + receive a freshly-generated `whsec_*` secret (returned once).
* `GET  /hosted/{intent_id}` — browser-facing HTML page with the simulated-behaviour dropdown.
* `POST /hosted/{intent_id}/submit` — browser form submission, runs the simulated behaviour, redirects to the merchant's `return_url`.
* `GET  /health` — liveness.

Outbound webhook delivery is driven by a worker with retries, DLQ, and HMAC signing with a per-endpoint secret.

## Simulated behaviours

Intent creation accepts an `X-Turnstyle-Behaviour` header with `deterministic_success`, `deterministic_failure`, `slow_success`, `pending_then_resolve`, `webhook_flake`, or `random`. The hosted page also exposes a dropdown for manual testing from a browser. Merchants (i.e. `box-office`) cannot select behaviours on behalf of the buyer — they can only set the header when creating the intent, which is all a real test harness would be able to do.

## Vendor boundary invariant

`payment-gateway` has tables for `payment_intents`, `charges`, `webhook_endpoints`, `webhook_deliveries`, and `api_keys`. It has no table or column for tenants, events, organizers, orders, or tickets. It does not import from `box-office`. It does not know what is being paid for. If any of that stops being true, this service has stopped being a useful teaching artifact.

## Database setup

Drizzle phased pipeline under `infra/postgres/`, same shape as the other Bun services. Single entry point: `bun db:setup`. RLS policies are emitted for parity with the rest of the platform but are wide-open (`USING (true)`) — payment-gateway has no tenant concept, account scoping is enforced at the query level. Runtime queries flow through `withSystem` and execute under `nucleus_services`; `nucleus_owner` is reserved for migrations and seed scripts. The `authenticated` role is unused on this service. See `backend/docs/architecture/DB_SETUP.md`.

## Webhook signature format

`X-Payments-Signature: t=<unix>,v1=<hex>` where `v1 = HMAC_SHA256(endpoint.secret, "<unix>.<raw_body>")`. Stripe-shaped. Receivers should reject deliveries whose timestamp is more than 5 minutes off local time.

## Stack

**Bun + TypeScript, Hono, Drizzle ORM.** REST only — no gRPC, no proto files. Hono hosts both the server-to-server JSON API (`/v1/...`) and the browser-facing hosted page (`/hosted/...`); Hono's HTML helpers are the reason this service is on Bun rather than the Node + Express side. Outbound webhook delivery worker runs under Bun against a Drizzle-modelled `webhook_deliveries` table with retries and a DLQ.

Tests: **`bun:test`**.

Vendor boundary; off-limits in interviews regardless. See `backend/docs/architecture/STACKS.md`.
