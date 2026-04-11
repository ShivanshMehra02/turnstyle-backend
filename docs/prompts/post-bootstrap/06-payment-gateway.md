# Agent prompt — payment-gateway (post-bootstrap pass)

**Read `docs/prompts/post-bootstrap/00-shared-preamble.md` first.**

You own `services/payment-gateway/` end-to-end. payment-gateway is
the platform's payments boundary — a Stripe-shaped stand-in. It
exposes a gRPC surface to box-office (`Charge`, `Refund`) and an
**outbound HTTP surface** to a fictional payment provider, plus a
webhook receiver for provider callbacks. The init pass left you
with a Drizzle schema and stub handlers. Bootstrap got the
container booting and migrations running. **19 unit tests fail.**

## Failures inherited from bootstrap (fix these first)

1. **19 unit test failures** in `npm test`. Same triage as
   support-core: env validation, runtime role mismatch, missing
   `SET LOCAL` GUCs in test setup. Fix the tests, do not mute
   them. If a test depends on writing as `nucleus_owner`, that's
   the test being wrong — payment-gateway also runs as
   `nucleus_services` at runtime.
2. **Container is `Up` but `/health` not exercised end-to-end.**
   Verify `curl http://localhost:4000/health` returns 200 from
   the host.
3. **`DATABASE_URL` env override** present.

## Build out (carry-over from init pass)

Full handler list in `docs/prompts/init/06-payment-gateway.md`.
Stubs to finish:

- `Charge` (gRPC) — idempotent on `{op}:{order_id}:{attempt_n}`.
  Writes a `payments` row in `pending`, calls the outbound
  provider HTTP, on success flips to `succeeded`, on decline to
  `declined`, on provider 5xx to `pending` and lets the webhook
  resolve it later. Returns `was_already_*`.
- `Refund` — idempotent. Calls provider HTTP. Same shape.
- `POST /webhooks/provider` — verify provider HMAC, look up
  `payments` row by provider reference, advance state, then
  POST to box-office's `/webhooks/payment-gateway` to forward.
  This is the round-trip webhook chain.
- `SyncTenant` receiver from identity-core — version-guarded.
  Maintains a local projection.

The **outbound HTTP provider client** lives in
`src/clients/provider.ts`. It MUST be configurable to point at
either the real provider or a mock URL via env (`PROVIDER_BASE_URL`).
This is critical for tests.

## Mock counterparties this service must SHIP

payment-gateway depends on **identity-core (gRPC `SyncTenant`
receiver only — passive)** and the **fictional payment provider
(HTTP, outbound)**. It also pushes webhooks to **box-office (HTTP,
outbound)**. Ship under `services/payment-gateway/tests/mocks/`:

- `provider.http.success.ts` — express/fastify app that responds
  to `POST /charges`, `POST /refunds`, `GET /charges/:id` with
  realistic Stripe-ish bodies. Returns 200, generates a
  deterministic provider reference (sha256 of idempotency key).
  Also exposes a `triggerWebhook(reference, status)` helper that
  POSTs back to payment-gateway's `/webhooks/provider` with a
  valid signature, so tests can drive the async settlement.
- `provider.http.failure.ts` — same routes, returns 402 (declined)
  by default; toggleable to 503 (provider down) or 500.
- `box-office.http.webhooks.ts` — a tiny HTTP server that
  represents box-office's `/webhooks/payment-gateway` endpoint,
  records every received webhook for assertion, and can be
  configured to respond 503 (so the retry loop can be tested).
- **Exported mocks for box-office to consume:**
  `payment-gateway.grpc.success.ts` and `.failure.ts`
  implementing `Charge` and `Refund` against the real `.proto`,
  with full idempotency tracking. box-office's tests will import
  these. List them in your changelog as exported.

`startMock(kind)` returns `{ port, stop }`. Tests set
`PROVIDER_BASE_URL=http://localhost:${port}` before instantiating
the real provider client.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
Fix the 19 inherited failures, then add:
- `idempotency-key.test.ts`
- `version-guard.test.ts`
- `provider-hmac.test.ts` — verify webhook signature, reject
  bad/skewed/replayed.
- `payment-state-machine.test.ts` — `pending → succeeded |
  declined | pending(provider-5xx) → succeeded`. Illegal
  transitions throw.

### Integration tests (`tests/integration/`)
Real Postgres + Redis. `nucleus_services`. RLS on.

- `charge-happy.integration.test.ts` — provider success mock.
  Charge → `payments.succeeded`. Replay → `was_already_*=true`.
- `charge-declined.integration.test.ts` — provider failure mock
  set to 402. Charge → `payments.declined`. No retry.
- `charge-provider-5xx.integration.test.ts` — provider 503.
  Charge → `payments.pending`. Then trigger the provider
  webhook with status=succeeded. Assert: state advances,
  box-office mock receives the forwarded webhook.
- `refund-happy.integration.test.ts`
- `webhook-receiver-happy.integration.test.ts` — provider POSTs
  a settlement, box-office mock receives the forward, assert
  the chain.
- `webhook-receiver-replay.integration.test.ts` — same webhook
  delivered twice; payment row updated once; box-office mock
  receives one forward (or two with the same body — clarify in
  the saga doc which one is correct, then assert it).
- `webhook-box-office-down.integration.test.ts` — box-office
  mock returns 503. Assert payment-gateway retries with backoff,
  records the attempt, eventually gives up and persists the
  failure for ops to drain.
- `sync-tenant-version-guard.integration.test.ts`
- `rls-isolation.integration.test.ts`

### E2E scenarios (touched by this service)

- `order-reserved-happy.test.ts`
- `order-ga-happy.test.ts`
- `order-payment-failed.test.ts`
- `webhook-retry.test.ts`
- `rls-isolation.test.ts`

## Done when

All eight post-bootstrap criteria green. 19 unit failures fixed,
provider mock set + box-office webhook mock + exported
payment-gateway mocks all shipped, integration suite green, e2e
scenarios above pass, changelog filed.
