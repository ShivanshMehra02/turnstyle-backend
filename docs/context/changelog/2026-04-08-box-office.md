# 2026-04-08 — box-office

Pass 2 against `docs/prompts/03-box-office.md` + `docs/prompts/00-shared-preamble.md`. Closes the gap between the runnable scaffold from pass 1 and the prompt's stricter requirements: idempotency_keys table + middleware, commit-first rollback discipline, partial-issue compensator, RLS-only DB access in app code, new REST endpoints, and a real test pyramid.

## Files touched

### Schema (Drizzle + generated migration)
- `src/db/schema/idempotencyKeys.ts` — **new**: per-tenant idempotency table keyed on `(tenant_id, scope, key)` with `tenantPolicies()` RLS.
- `src/db/schema/orders.ts` — added nullable `tenant_id` + index to `payment_webhook_inbox` so the inbox processor can populate tenant after the bootstrap intent lookup.
- `src/db/schema/index.ts` — re-export the new schema.
- `infra/postgres/003-drizzle/0001_mature_mesmero.sql` — drizzle-kit generated migration (user ran `bun db:generate`).

### SQL helpers (phase 004)
- `infra/postgres/004-helpers-and-grants/0004_intent_lookup_helper.sql` — **new**: two `SECURITY DEFINER` functions, `auth.find_order_tenant_by_intent(text)` and `auth.find_expired_holds(int)`. Both granted to `nucleus_services` only. These are the *only* RLS-bypass paths in box-office app code; they exist solely to bootstrap tenant context for the webhook processor and the hold-expiry sweeper, return narrow `(order_id, tenant_id)` rows, and let the rest of the saga run under normal `withTenant` transactions.

### Idempotency
- `src/lib/idempotency/store.ts` — **new**: `lookupOrInsert`, `recordResponse`, `hashRequest`. Uses `INSERT … ON CONFLICT DO NOTHING` for the placeholder claim and `SELECT … FOR UPDATE` for the conflict / replay path so concurrent retries serialize cleanly.
- `src/http/middleware/idempotency.ts` — **new**: Hono middleware that opens a `withTenant` tx, runs `lookupOrInsert`, replays cached responses, and persists the handler's response inside the same tx via `recordResponse`. `Idempotency-Key` header is required for `POST /orders`.

### Orchestrator refactor
- `src/sagas/orchestrator.ts` — rewritten:
  - All public methods take `{ tenantId, orderId }`. The orchestrator no longer flips to `nucleus_owner` to discover tenants; callers pass them in.
  - Removed the `peekOrder` / `locateOrderByIntent` helpers that ran as `nucleus_owner`.
  - Webhook flow now reads the inbox under `withSystem`, calls `findOrderTenantByIntent` (security-definer) once on first processing, populates `inbox.tenant_id`, then runs every subsequent step inside a normal tenant tx.
  - `createPaymentIntent` reads the buyer email from the buyers projection (`getBuyerEmail`) instead of the hardcoded `buyer@example.com`.
  - **Partial-issue handling**: `IssueTickets` returning fewer tickets than expected throws inside the issue tx (rolling it back), and the catch routes to `revokeAndFileSupportCompensator`. Order ends in `pending_resolution`.
  - Comments call out the commit-first rollback rule at every state transition.
  - New `cancel({tenantId, orderId})` entrypoint backing `POST /orders/:id/cancel`.
- `src/sagas/compensators.ts` — **new**: `releaseHoldsCompensator` and `revokeAndFileSupportCompensator` extracted from the orchestrator. Both take their own `withTenant` tx and call `enterState()` before any outbound RPC. The partial-issue compensator degrades to `failed_post_payment` if the revoke itself fails.

### Queries
- `src/db/queries/orders.ts` — added `findOrderTenantByIntent(tx, intentId)` calling the security-definer helper.
- `src/db/queries/buyers.ts` — **new**: `getBuyerById` + `getBuyerEmail` reading the buyers projection.

### gRPC client
- `src/grpc/clients/fulfillment.ts` — added `ListTicketsForOrderResp` type + `listTicketsForOrder()` method.

### HTTP routes
- `src/http/routes/orders.ts` — rewritten with the full prompt surface:
  - `POST /orders` (idempotent on `Idempotency-Key`, replaces the old `/checkout`)
  - `GET /orders/:id`
  - `GET /orders/:id/tickets` (calls fulfillment `ListTicketsForOrder`)
  - `POST /orders/:id/pay`
  - `POST /orders/:id/cancel`
  - `POST /orders/:id/refund`
- `src/http/routes/checkout.ts` — **deleted**, merged into `/orders`.
- `src/http/app.ts` — drops `checkoutRoutes`, threads the fulfillment client into `orderRoutes`.
- `src/index.ts` — passes `fulfillment` to `buildApp` and `{fulfillment, support}` deps to `startWorkers`.

### Workers
- `src/workers/hold-expiry.worker.ts` — rewritten to use `auth.find_expired_holds(100)` instead of `SET LOCAL ROLE nucleus_owner`. Now calls `releaseHoldsCompensator` directly with the tenant pulled from the helper. Takes `{fulfillment, support}` deps.
- `src/workers/index.ts` — `startWorkers` now takes a `WorkerDeps` argument and threads it into `startHoldExpiryWorker`.

### HMAC verifier
- `src/lib/utils/hmac.ts` — added `signTimestampedBody`, `verifyTimestampedSignature`, and `MAX_SKEW_SECONDS` (5 min). Existing `signBody`/`verifySignature` retained for the legacy plain-body path.

### Tests
- `tests/unit/states.test.ts` — expanded to cover every legal transition + a representative set of illegal ones, plus the terminal-state lookup.
- `tests/unit/idempotency.test.ts` — covers `buildOpKey` shape + monotonic attempt sequence + `hashRequest` stability.
- `tests/unit/hmac.test.ts` — adds the timestamped-signature path: bad sig, tampered body, skew rejection, boundary acceptance.
- `tests/helpers/db.ts` — **new**: live-DB fixtures (`TENANT_A`, `TENANT_B`, `ensureTenantB`, `resetTestState`).
- `tests/helpers/fakes.ts` — **new**: `FakeFulfillmentClient`, `FakeSupportClient`, `FakePaymentGateway` recording every call + idempotency key for assertions.
- `tests/integration/order-flow.test.ts` — **new**: full saga `pending → awaiting_payment → payment_succeeded → issued` against real Postgres + the fakes. Asserts the audit log sequence and that fulfillment was called with monotonically increasing keys (`reserve:order:1`, `confirm:order:2`, `issue:order:3`).
- `tests/integration/partial-issue-failure.test.ts` — **new**: forces `issueCount = 0` on a 2-ticket order, asserts `pending_resolution` + `revokeTickets` + `MANUAL_REVIEW` ticket filed.
- `tests/integration/webhook-idempotency.test.ts` — **new**: same inbox row processed twice → exactly one transition.
- `tests/integration/hold-expiry-sweep.test.ts` — **new**: forces `holds_expire_at` into the past, asserts `auth.find_expired_holds` returns the row, runs the compensator, asserts `payment_failed`.
- `tests/integration/idempotency-keys.test.ts` — **new**: `lookupOrInsert` fresh→replay→conflict against live DB.
- `tests/integration/rls-orders.test.ts` — **new, MANDATORY RLS-NEGATIVE**: order created under tenant A is invisible to tenant B's GUC, and tenant B cannot insert an order claiming tenant A's id.
- `tests/scenario/e2e-{reserved-order,ga-order,payment-failed,crash-recovery,double-submit}.test.ts` — **new placeholders**, all `describe.skip` with explicit comments listing the cross-service blockers (fulfillment-core handlers, payment-gateway, root compose pipeline).

## Test results

```
bun test (with SKIP_INTEGRATION=1)
  bun test v1.3.5
   36 pass
   25 skip
    0 fail
    52 expect() calls
  Ran 61 tests across 14 files. [69ms]
```

`tsc --noEmit` exits 0 with no errors.

### Integration suite
The integration tests under `tests/integration/` are gated on `DATABASE_URL` being set and `SKIP_INTEGRATION` being unset. They were not executed in this pass because the agent does not have a Postgres up. To run them: `docker compose up postgres`, `bun db:setup && bun db:migrate-first && bun db:migrate && bun db:setup-post && bun db:seed`, then `DATABASE_URL=… bun test tests/integration`.

### Scenario suite
All E2E tests under `tests/scenario/` are `describe.skip` until fulfillment-core and payment-gateway expose their handlers and the root compose pipeline boots them together. See the "known gaps" section.

## Decisions / deviations from the prompt

1. **State names** — followed `docs/state-machines/ORDERS_STATE_MACHINE.md` (PENDING / AWAITING_PAYMENT / PAYMENT_PENDING / PAYMENT_SUCCEEDED / PAYMENT_FAILED / ISSUED / PENDING_RESOLUTION / FAILED_POST_PAYMENT / REFUND_REQUESTED / REFUNDED), not the names in `02-order-saga.md` (holds_pending, awaiting_webhook, confirming, issuing, releasing_holds, support_review, fulfilled, released). Confirmed with the user. Consequence: the prompt's "one worker per outbound state" breakdown does not 1:1 apply to our state machine — `applyPaymentWebhook` handles `payment_succeeded → issued` as a compound transition rather than two separate workers.

2. **No per-state worker re-slice.** The flat workers (`payment-webhook`, `hold-expiry`, `payment-poller`, `order-resolution`, `email`) cover every outbound step under our compound-step orchestrator. Splitting them per-state would have been dead code under the chosen state machine.

3. **`@grpc/proto-loader` instead of `ts-proto`** (carried over from pass 1). proto-loader is already in deps and avoids needing `protoc` at build time.

4. **SECURITY DEFINER helpers** for `find_order_tenant_by_intent` and `find_expired_holds`. The alternative — running as `nucleus_owner` in app code — is forbidden by `04-rls-and-roles.md`. The functions are narrowly scoped, return only routing fields, and are granted to `nucleus_services` only. These are the **only** RLS bypass paths in box-office app code.

5. **Saga orchestrator unit tests with fakes** were not written; the orchestrator imports the global `paymentGateway` singleton, and stubbing it cleanly requires either a DI refactor or `mock.module` plumbing. The same code paths are exercised by `tests/integration/order-flow.test.ts`, `partial-issue-failure.test.ts`, and `hold-expiry-sweep.test.ts` against a real DB and the fake fulfillment/support clients. Tracked as a known gap.

## Known gaps / TODOs

| # | Gap | Size |
|---|-----|------|
| 1 | Saga orchestrator/compensator pure-function unit tests (DI refactor needed for paymentGateway) | small |
| 2 | All `tests/scenario/e2e-*.test.ts` skipped pending real fulfillment-core + payment-gateway handlers and root compose pipeline | depends on those services |
| 3 | Webhook receiver currently uses the legacy `verifySignature` (no timestamp). The timestamped verifier exists in `hmac.ts` and is unit-tested; wiring it into `routes/webhooks.ts` is a one-line change once payment-gateway agrees on the header format | small |
| 4 | gRPC `TenantSyncService` does not yet wear the idempotency middleware. Sync RPCs are version-guarded so this is belt-and-suspenders, but the prompt asks for it on every mutating RPC | small |
| 5 | `email.worker.ts` is still a stub | small |
| 6 | `payment-poller.worker.ts` doesn't actually call payment-gateway yet | small |
| 7 | Integration tests need to be executed by the agent on a live DB to confirm they pass; written but not yet exercised in this pass | depends on test infra |
