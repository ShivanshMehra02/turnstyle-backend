# Agent prompt — box-office (post-bootstrap pass)

**Read `docs/prompts/post-bootstrap/00-shared-preamble.md` first.**

You own `services/box-office/` end-to-end. box-office owns the
`orders` aggregate (the only writer) and runs the order saga
across fulfillment-core and payment-gateway. The init pass left
you with a Drizzle schema, the saga skeleton, and stub gRPC
handlers. Bootstrap got the container booting and migrations
running. **Two unit tests fail and the saga is not exercised
end-to-end.**

## Failures inherited from bootstrap (fix these first)

1. **2 unit test failures** in `npm test`. Open them, read the
   diff, fix them. They're likely env-validation or import-order
   issues from the env-var renames bootstrap did. Do NOT mute them.
2. **Container boots but the saga has never run.** Verify that
   `grpcurl -plaintext localhost:50051 list` returns the BoxOffice
   service and that you can call a no-op handler.
3. **`DATABASE_URL` env override.** Bootstrap injects
   `DATABASE_URL=postgresql://nucleus_services:...@postgres:5432/box_office`
   in `docker-compose.yml`. The runtime role is `nucleus_services`
   — RLS is real. Do not "fix" a failing query by switching to
   `nucleus_owner`.

## Build out (carry-over from init pass)

The full handler list and saga state machine are in
`docs/prompts/init/03-box-office.md` and
`docs/context/02-order-saga.md`. The pieces still stubbed:

- `CreateOrder` (gRPC) — write `orders` row in `pending`, kick
  off the saga.
- `Saga.PlaceHolds` — call fulfillment-core `PlaceHolds`. On
  success → `holds_placed`. On failure → `failed` (compensator
  not needed: nothing committed downstream yet).
- `Saga.Charge` — call payment-gateway `Charge`. On success →
  `charged`. On failure → call fulfillment-core `ReleaseHolds`
  (compensator), then `failed`.
- `Saga.Issue` — call fulfillment-core `IssueTickets`. On
  success → `complete`. On failure → call payment-gateway
  `Refund` + fulfillment-core `ReleaseHolds`, then `failed`.
- Webhook receiver `POST /webhooks/payment-gateway` — HMAC
  verified, idempotent, drives the saga forward (handles
  out-of-order webhook arrivals via the version guard).
- `SyncTenant` receiver from identity-core — version-guarded.
- Crash-recovery worker — every N seconds, find orders stuck in
  `pending|holds_placed|charged` past a deadline, reload from DB,
  resume the saga from the last persisted step (idempotent
  forward calls take care of duplicates).
- Reserved vs GA branch — reserved orders carry a `seat_ids[]`,
  GA orders carry a `quantity`. Both routes resolve in
  fulfillment-core; box-office just passes the discriminator.

## Mock counterparties this service must SHIP

box-office depends on **identity-core**, **fulfillment-core**,
and **payment-gateway** (gRPC), and also receives **HTTP webhooks
from payment-gateway**. Ship under
`services/box-office/tests/mocks/`:

- `fulfillment-core.grpc.success.ts` — implements
  `fulfillment-core/proto/server/fulfillment.proto`'s
  `PlaceHolds`, `ReleaseHolds`, `IssueTickets`, all idempotent
  (track keys in-memory). Returns realistic shapes (hold IDs,
  ticket IDs as deterministic UUIDs).
- `fulfillment-core.grpc.failure.ts` — toggleable: every method
  returns `UNAVAILABLE` by default; per-method override so a
  test can say "PlaceHolds succeeds but IssueTickets fails" to
  exercise the compensator branch.
- `payment-gateway.grpc.success.ts` — `Charge` returns
  `was_already_*=false` then `=true` on replay; `Refund` same.
- `payment-gateway.grpc.failure.ts` — `Charge` returns
  `FAILED_PRECONDITION` (declined card) by default; toggleable
  to `UNAVAILABLE` (provider down).
- `payment-gateway.http.webhooks.ts` — a tiny HTTP **client**
  helper that signs and POSTs synthetic webhooks at box-office's
  own `/webhooks/payment-gateway` endpoint, so saga tests can
  drive the receiver path.
- `identity-core.grpc.success.ts` — `SyncTenant` push receiver
  is exercised by tests that simulate identity-core pushing a
  tenant. Implement just enough for box-office to ack.

`startMock(kind)` returns `{ port, stop }`. The real client
classes get instantiated against `localhost:${port}`.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `idempotency-key.test.ts`
- `version-guard.test.ts`
- `state-machine.test.ts` — every legal `orders.state`
  transition; assert illegal transitions throw.
- `webhook-hmac.test.ts` — accepts valid, rejects bad, rejects
  skew + replay.

### Integration tests (`tests/integration/`)
Real Postgres + Redis. Runtime role `nucleus_services`. RLS on.

- `order-reserved-happy.integration.test.ts` — fulfillment +
  payment success mocks. CreateOrder → PlaceHolds → Charge →
  IssueTickets → `complete`. Assert idempotency-key rows persisted
  per step.
- `order-ga-happy.integration.test.ts` — same, GA branch
  (`quantity`-based).
- `order-payment-failed.integration.test.ts` — fulfillment success
  + payment failure (`FAILED_PRECONDITION`). Assert: holds
  released, order `failed`, NO Issue call observed.
- `order-fulfillment-issue-fails.integration.test.ts` —
  fulfillment success on PlaceHolds, payment success, fulfillment
  failure on IssueTickets. Assert: Refund called, ReleaseHolds
  called, order `failed`. **This is the compensator test.**
- `order-crash-recovery.integration.test.ts` — kill the saga
  process mid-flight (simulate by setting state to
  `holds_placed` and not advancing). Run the recovery worker.
  Assert it picks up, re-issues the same idempotency keys, and
  the mock observes them as replays (`was_already_*=true`),
  driving the order to `complete` without double-charging.
- `webhook-out-of-order.integration.test.ts` — drive the saga
  forward via webhook arrivals delivered out of order. Version
  guard must absorb the stale ones.
- `idempotent-replay.integration.test.ts` — CreateOrder twice
  with the same key, assert second call returns the first
  response verbatim and the mocks see exactly one downstream
  call sequence.
- `rls-isolation.integration.test.ts` — two tenants, two orders,
  assert tenant A cannot see tenant B's orders.

### E2E scenarios (touched by this service)

- `order-reserved-happy.test.ts`
- `order-ga-happy.test.ts`
- `order-payment-failed.test.ts`
- `order-crash-recovery.test.ts`
- `webhook-retry.test.ts`
- `oversell-stress.test.ts` (jointly with fulfillment-core — the
  uniqueness constraint actually lives in fulfillment, but
  box-office must surface the failure cleanly)
- `rls-isolation.test.ts`

## Done when

All eight post-bootstrap criteria green. Container boots clean
from `make nuke`, both unit failures fixed, all the integration
tests above green, all five gRPC dependency mocks shipped,
e2e scenarios above pass, changelog at
`docs/context/changelog/YYYY-MM-DD-box-office-postbootstrap.md`.
