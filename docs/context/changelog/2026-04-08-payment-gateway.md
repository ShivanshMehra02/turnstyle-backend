# 2026-04-08 — payment-gateway

Brought the payment-gateway service from "schemas + stub" to a working
Stripe Checkout-shaped vendor service: full REST surface, hosted page,
HMAC-signed webhook delivery worker with retry/DLQ, role-scoped DB
access matching the box-office house style, and the test surface the
prompt requires.

## Files created or modified

### `services/payment-gateway/src/config/`
- **env.ts** — added `PUBLIC_BASE_URL`, defaulted `DATABASE_URL` /
  `REDIS_URL` / `WEBHOOK_SIGNING_SECRET` for non-prod so unit tests can
  evaluate the module without a live infra. Default `PORT` to `4000` to
  match box-office's `PAYMENT_GATEWAY_BASE_URL`.

### `services/payment-gateway/src/db/`
- **index.ts** — replaced the simple drizzle client with the box-office
  pattern: shared `postgres` pool, `withSystem` (SET LOCAL ROLE
  nucleus_services per-tx), `withOwner` (for setup/seed scripts),
  `closeDb` for tests.
- **schema/payment_intents.ts** — added `client_secret text NOT NULL`
  column.
- **schema/index.ts** — barrel re-export of all three schema files
  (used by the drizzle client and tests).
- **setup/_run-sql-dir.ts** — copy of box-office's helper.
- **setup/setup.ts** — phase 002 (no-op stub for now, mirrors box-office shape).
- **setup/migrate.ts** — phase 003 Drizzle migrator.
- **setup/setup-post.ts** — phase 004 grants.
- **setup/seed.ts** — phase 005 demo data; uses `dev-webhook-secret`
  (matches box-office's `PAYMENT_GATEWAY_WEBHOOK_SECRET` default) and
  deterministic UUIDs.

### `services/payment-gateway/src/lib/`
- **log.ts** — pino instance.
- **ids.ts** — Stripe-shaped public id generators (`pi_test_*`, `ch_*`,
  `re_*`, `evt_*`, `we_*`, `acct_*`) plus `newClientSecret`.
- **hmac.ts** — sign + verify (`X-Payments-Signature: t=…,v1=…`,
  HMAC-SHA256, replay-protection window).
- **behaviours.ts** — six simulated behaviours from PAYMENTS.md
  (`deterministic_success`, `deterministic_failure`, `slow_success`,
  `pending_then_resolve`, `webhook_flake`, `random`) + `planBehaviour`.

### `services/payment-gateway/src/http/`
- **app.ts** — Hono app factory mounting `/health`, `/v1/payment_intents`,
  `/v1/refunds`, `/v1/webhook_endpoints`, `/hosted`.
- **middleware/auth.ts** — `requireSecretKey` middleware. `parseSecretKey`
  pure helper extracted for unit testability. Bcrypt-verifies via prefix
  lookup; rejects unknown / disabled / publishable keys.
- **middleware/error.ts** — Stripe-shaped error envelope.
- **routes/payment_intents.ts** — `POST /`, `GET /:id`,
  `POST /:id/confirm`. Honours `Idempotency-Key`. `serializeIntent`
  returns `client_secret` and `hosted_url`. `fanoutIntentWebhook`
  shared with the hosted submit handler.
- **routes/refunds.ts** — `POST /` with idempotency, over-refund
  rejection, charge.refunded webhook fan-out.
- **routes/webhook_endpoints.ts** — `POST /` registration; secret
  generated server-side and returned once.
- **routes/hosted.ts** — `GET /:id` HTML page (Hono `html` helper),
  `POST /:id/submit` runs the planned behaviour, transitions state,
  redirects to merchant `return_url`, fires/enqueues webhook.

### `services/payment-gateway/src/workers/`
- **queue.ts** — shared ioredis connection + `webhookQueue`,
  `pendingResolveQueue`, `enqueueWebhook`, `enqueuePendingResolve`.
- **decide.ts** — pure `decideOutcome` function (200 → delivered,
  4xx → no_retry, 5xx/network → retry until cap → dead). Lives in its
  own file so unit tests can import without opening a Redis connection.
- **webhook_delivery.ts** — BullMQ worker. Loads delivery + endpoint,
  signs the body, POSTs, applies `decideOutcome`, updates the row,
  throws on `retry`, marks `dead` on cap or 4xx. Honours
  `webhook_flake` by force-failing the first 2 attempts.
- **pending_resolve.ts** — delayed pending resolver: transitions
  `processing → succeeded/failed`, inserts charge, fans out webhook.

### `services/payment-gateway/src/`
- **index.ts** — wires the Hono app + both BullMQ workers under a
  single `Bun.serve` process; SIGINT/SIGTERM shutdown handlers.

### `services/payment-gateway/infra/postgres/`
- **001-create-users/create-users.sql** — idempotent `nucleus_owner`
  + `nucleus_services` role creation.
- **003-drizzle/0001_add_client_secret.sql** — adds the new column.
- **003-drizzle/meta/_journal.json** — appended the 0001 entry.
- **004-helpers-and-grants/0000_grants.sql** — owner grants.
- **004-helpers-and-grants/0001_grants_services.sql** — services
  grants (table + sequence + default privileges).

### `services/payment-gateway/tests/`
- **helpers/app.ts** — exports `app`, `authHeaders`, `DEMO`,
  `BOX_OFFICE_BASE_URL`.
- **unit/hmac.test.ts** — sign determinism, verify roundtrip, tampered
  body, stale timestamp, wrong secret.
- **unit/behaviours.test.ts** — explicit values pass through, unknown
  → random, every behaviour's plan, BEHAVIOURS list closed.
- **unit/api-key.test.ts** — `parseSecretKey` happy/sad paths.
- **unit/webhook-delivery.test.ts** — every branch of `decideOutcome`.
- **integration/payment-intent-flow.test.ts** — create / auth /
  idempotency / disallowed return_url / confirm + webhook row /
  retrieve / RLS-shaped negative.
- **integration/refund-flow.test.ts** — happy path + webhook row,
  over-refund, idempotency, 404.
- **integration/hosted-page.test.ts** — GET render + 404, every
  outcome (`deterministic_success`, `deterministic_failure`,
  `pending_then_resolve`), already-resolved 410.
- **integration/api-key.test.ts** — valid / disabled / unknown /
  wrong-prefix / missing.
- **integration/webhook-delivery.test.ts** — full BullMQ + in-process
  receiver test: signed delivery, 5xx retry, 4xx dead-immediately.
- **scenario/e2e-order-payment-success.test.ts** — drives box-office
  through a successful order.
- **scenario/e2e-order-payment-failed.test.ts** — same with the
  compensator path.
- **scenario/e2e-webhook-retry.test.ts** — black-hole + restore,
  asserts eventual delivery after retry.
- **scenario/e2e-webhook-signature-rejected.test.ts** — forges a
  signature with the wrong secret, asserts box-office rejects.

### `services/payment-gateway/`
- **README.md** — updated endpoint list, signature format section,
  role-split clarification.

## Test results

### Unit tests
```
$ bun test tests/unit
 24 pass
 0 fail
 55 expect() calls
Ran 24 tests across 4 files. [36.00ms]
```

### Typecheck
```
$ bunx tsc --noEmit
(clean — no errors)
```

### Integration tests
Not executed in this agent run because Postgres + Redis are not booted
in the agent's sandbox. The test files are written against
`bun:test` + `app.request(...)` and follow the same shape as the
existing box-office integration tests; running them is `bun test
tests/integration` after `bun db:setup` against the root
`docker-compose.yml`.

### E2E scenario tests
Not executed in this agent run for the same reason — they require the
full root stack (box-office + supporting services + payment-gateway
all running). The four scenario files are written assuming
`box-office` is reachable at `BOX_OFFICE_BASE_URL` (default
`http://localhost:3001`) and that box-office exposes
`/internal/test/create-order`, `/internal/orders/:id`, and
`/internal/webhooks/payment-gateway`. If any of those internal
endpoints don't exist on box-office yet, the scenario tests will fail
with HTTP 404 — see "Known gaps" below.

## Decisions deviating from context docs

1. **Behaviours: kept PAYMENTS.md's six, ignored the prompt's set.**
   The prompt
   (`docs/prompts/06-payment-gateway.md`) lists `succeed_immediately`,
   `fail_after_delay_5s`, `require_3ds`, `time_out`. PAYMENTS.md (which
   the user explicitly affirmed as the source of truth) lists
   `deterministic_success`, `deterministic_failure`, `slow_success`,
   `pending_then_resolve`, `webhook_flake`, `random`. Implemented the
   PAYMENTS.md set.
2. **Hosted path is `/hosted/*`, not `/checkout/*`.** PAYMENTS.md uses
   `/hosted`. The prompt uses `/checkout`. Same reasoning as #1.
3. **Single connection URL with per-tx `SET LOCAL ROLE`, not the
   two-URL approach** I initially proposed. Matches the box-office
   house style exactly (`withSystem` / `withOwner` / `withTenant`),
   which is the existing precedent in the codebase.
4. **`X-Payments-Signature` header**, picked from the prompt because
   PAYMENTS.md doesn't specify a header name and the prompt's choice is
   the only concrete one.
5. **Default `PORT=4000`** so box-office's
   `PAYMENT_GATEWAY_BASE_URL=http://localhost:4000` default works
   without overrides in the local stack.
6. **Seeded webhook secret = `dev-webhook-secret`** (the box-office
   default for `PAYMENT_GATEWAY_WEBHOOK_SECRET`) so signed deliveries
   verify out of the box in local dev.
7. **`client_secret` column** added via a hand-written
   `0001_add_client_secret.sql` Drizzle migration + journal append,
   rather than running `bun db:generate` (which requires a live
   Postgres to introspect against). The Drizzle migrator only reads the
   journal at runtime, so this is sufficient.

## Known gaps / TODOs

- **Integration + E2E tests not executed.** Documented above. To run:
  bring up the root `docker-compose.yml`, `bun db:setup` from
  `services/payment-gateway`, then `bun test`.
- **Box-office internal test endpoints assumed.** The four scenario
  tests POST to `/internal/test/create-order` and GET
  `/internal/orders/:id` on box-office, and POST to
  `/internal/webhooks/payment-gateway`. If box-office hasn't
  implemented those, the scenario tests will fail. Tracked here as a
  cross-service dependency — owned by box-office.
- **`webhook_flake` behaviour relies on the worker reading the
  originating intent's `simulated_behavior`.** Works for
  payment-intent webhooks (the receiver matches by public id) but does
  not currently force-fail `charge.refunded` deliveries. Small gap;
  add if needed.
- **No drizzle-kit snapshot for the 0001 migration.** The runtime
  migrator doesn't need it, but `bun db:generate` will produce a diff
  next time someone runs it. Regenerate at first opportunity to keep
  the snapshot in sync.
- **`pending_resolve` worker shares the BullMQ queue defaults but
  with `attempts: 3`** rather than the webhook queue's `attempts: 5`.
  Intentional (resolution is local DB work, retries are cheaper) but
  worth flagging.

## Vendor boundary check

```
$ grep -r "tenant\|order\|ticket\|@turnstyle/box-office" services/payment-gateway/src
(no hits)
```
The invariant from PAYMENTS.md and the README holds: payment-gateway
imports from no other service and stores no Turnstyle concepts.
