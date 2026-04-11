# Agent prompt — payment-gateway

**Read `docs/prompts/00-shared-preamble.md` first.**

You own `services/payment-gateway/`. This is a vendor-boundary service
shaped like Stripe Checkout (Shape A, NOT Elements). It is a real
service with its own database, its own HMAC webhook signing, and a
hosted checkout page. In production we would replace it with real
Stripe by changing 4 config values.

## Context specific to this service

- **Vendor boundary.** No `tenant_id` columns. Policies are
  owner+services only (no `authenticated`) — end users never touch
  this database directly. box-office is the only caller that
  matters.
- **Stripe Checkout shape.** Exposes `POST /v1/payment_intents`
  (create with a `return_url` + `simulated_behavior`), hosts
  `GET /checkout/:intent_id` as a real HTML page with a
  completion-type dropdown for backend-only testing, and emits
  HMAC-signed webhooks back to box-office on state change.
- **Simulated behaviors.** For interview repeatability, the service
  accepts a `simulated_behavior` field on intent creation with values
  like `succeed_immediately`, `fail_after_delay_5s`, `require_3ds`,
  `time_out`. The hosted checkout page honors the behavior so
  scenario tests can deterministically walk the happy + sad paths.
- **Webhook delivery.** Async with retries. Every delivery attempt
  is a `webhook_deliveries` row; the delivery worker picks up rows
  with `next_attempt_at < now` and attempts them. HMAC-signed over
  the raw body + timestamp. Dead-letter after N attempts.

## What's already there

Drizzle schemas (accounts, api_keys, payment_intents, charges,
refunds, webhook_endpoints, webhook_deliveries), generated SQL
migration, some unit tests (`behaviours.test.ts`, `hmac.test.ts`).
Handlers, the hosted page, and the webhook worker are stubs.

## What to build

1. **REST API** (Stripe-shaped):
   - `POST /v1/payment_intents` — create. Returns `{id, client_secret,
     checkout_url, status}`.
   - `GET /v1/payment_intents/:id` — retrieve.
   - `POST /v1/payment_intents/:id/confirm` — manual confirm (for
     tests).
   - `POST /v1/refunds` — create. Triggers a `charge.refunded`
     webhook.
   - `POST /v1/webhook_endpoints` — register a webhook URL + secret.
   - `GET /health`.

2. **Hosted checkout page** at `GET /checkout/:intent_id` — a real
   HTML page with a form letting the tester pick an outcome
   (`succeed`, `fail`, `abandon`, `3ds_challenge`). On submit, the
   intent transitions and the webhook is enqueued.

3. **Webhook delivery worker** — BullMQ-backed. Picks up
   `webhook_deliveries` rows, POSTs to the registered URL with an
   HMAC-signed body, records the response, schedules retries with
   exponential backoff, dead-letters after N.

4. **HMAC signer** — header format `X-Payments-Signature: t=...,v1=...`
   where `v1` is `hmac_sha256(secret, f"{t}.{raw_body}")`. Exactly
   matches the Stripe shape.

5. **API key auth** — `POST /v1/*` endpoints require
   `Authorization: Bearer {api_key}`. Lookup the key's prefix + hash
   in `api_keys`. Reject if missing or disabled. 401 on bad key.

6. **Connection wrapper** — same pattern as the other services but
   with vendor-boundary policies (no `authenticated` role setup).

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `behaviours.test.ts` — EXPAND: every simulated behavior, every
  transition.
- `hmac.test.ts` — EXPAND: good sig, bad sig, skewed timestamp,
  replay.
- `api-key.test.ts` — valid key, disabled key, unknown key, wrong
  prefix.
- `workers/webhook-delivery.test.ts` — success, 500 retry, 400
  no-retry, dead-letter after N.

### Integration tests (`tests/integration/`)
- `payment-intent-flow.test.ts` — against real Postgres: create
  intent with `succeed_immediately`, assert state transition and
  webhook delivery row is enqueued.
- `refund-flow.test.ts` — charge succeeds, refund issued, webhook
  delivered.
- `hosted-page.test.ts` — load the checkout page via supertest, POST
  each outcome, assert the resulting state.

### E2E scenarios (`tests/scenario/`)
- `e2e-order-payment-success.test.ts` — booted against real
  box-office: full order through checkout success, assert the
  webhook lands at box-office and the saga advances.
- `e2e-order-payment-failed.test.ts` — same but with `fail`, assert
  box-office runs the compensator.
- `e2e-webhook-retry.test.ts` — kill box-office between intent
  creation and webhook delivery, assert the delivery worker retries
  with exponential backoff, bring box-office back, assert eventual
  delivery.
- `e2e-webhook-signature-rejected.test.ts` — tamper with the
  webhook signature, assert box-office rejects it.

## Done when

Shared preamble's "done" passes AND the E2E integration with
box-office's saga runs green in both success and failure paths.
