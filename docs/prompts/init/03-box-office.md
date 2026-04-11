# Agent prompt — box-office

**Read `docs/prompts/00-shared-preamble.md` first, then re-read
`docs/context/02-order-saga.md` carefully. The saga is the centerpiece
of round 1 and round 2, and it lives in this service. Get it right.**

You own `services/box-office/` end-to-end. box-office is the
customer-facing catalog + order-placement service. It owns the
`orders` table — no other service writes to it. It orchestrates the
order saga by calling fulfillment-core (gRPC) and payment-gateway
(HTTP) and processing webhooks.

## Context specific to this service

- **Single-writer rule on `orders`.** Only box-office writes this
  table. Fulfillment-core does not read it, does not FK into it,
  does not know it exists. This is a saga-containment invariant and
  candidates should notice it in round 1.
- **The saga orchestrator** lives in box-office. fulfillment-core
  exposes idempotent primitives (`ReserveHolds`, `ConfirmHolds`,
  `ReleaseHolds`, `IssueTickets`, `RevokeTickets`); box-office is
  the state machine that calls them in order. Every call's
  idempotency key is `{op}:{order_id}:{attempt_n}` where `attempt_n`
  is read from `orders.last_saga_attempt` inside the transaction
  that transitions state.
- **Reserved vs GA branch** is inside `fulfillment.ReserveHolds` —
  box-office passes `HoldItem` with either `seat_ids` or `ga_quantity`
  and lets fulfillment route. Box-office does not branch on tier
  kind itself.
- **payment-gateway** is a real service, not a mock. box-office calls
  its REST API to create a payment intent and receives HMAC-signed
  webhooks back. The webhook verifier is in
  `src/middlewares/payment-webhook-verifier.ts` (or similar).
- **Projections**: box-office holds projections of `tenants`,
  `venues`, `buyers` via the sync chain. These are read-only.
- Candidates in round 1 are asked "walk me through what happens
  when a buyer redeems a ticket". The walkthrough crosses box-office
  boundaries twice: once when the order was created (box-office →
  fulfillment reservation) and once when the ticket is scanned
  (scanner-ingest → fulfillment, not box-office). Comments should
  help the reader follow both paths without tripping over "why
  doesn't box-office see the redemption".

## What's already there

Drizzle schemas (orders, order_items, events, event_tiers, venues,
buyers projection, tenants projection, payment_webhook_inbox,
order_saga_events), generated SQL migration, some unit tests
(`idempotency.test.ts`, `states.test.ts`, `hmac.test.ts`). The saga
orchestrator and the workers are stubs.

## What to build

1. **REST API** for catalog and order placement:
   - `GET /events`, `GET /events/:id` (authenticated, tenant-scoped
     via RLS).
   - `POST /orders` — create a draft order with tier selections and
     seat ids. Transitions to `holds_pending` and enqueues the first
     saga step.
   - `GET /orders/:id`, `GET /orders/:id/tickets`.
   - `POST /orders/:id/cancel` — compensator trigger.
   - `POST /webhooks/payment` — HMAC-verified webhook receiver. Writes
     to `payment_webhook_inbox` and enqueues a saga step. Idempotent
     on the webhook event id.

2. **gRPC server** — `TenantSyncService` (receiver only): `SyncTenant`,
   `SyncUser` (no-op, box-office doesn't project users), `SyncBuyer`,
   `SyncMembership` (no-op). All version-guarded.

3. **Saga orchestrator** — `src/saga/orchestrator.ts`. Reads the
   state machine from `02-order-saga.md`. Every state transition
   follows the pattern: load order with `SELECT ... FOR UPDATE`,
   bump `last_saga_attempt`, update `state`, commit, make the remote
   call, process the response, enter the next state.

4. **Saga state workers** — one BullMQ worker per state that has
   outbound work:
   - `holds-pending.worker.ts` — call `fulfillment.ReserveHolds`,
     advance to `payment_pending` on success, `failed_holds` on error.
   - `payment-pending.worker.ts` — call `payment-gateway.POST /payment_intents`,
     advance to `awaiting_webhook` on success.
   - `awaiting-webhook.worker.ts` — no outbound work, but has a
     sweep for `holds_expire_at` reached → `releasing_holds`.
   - `confirming.worker.ts` — call `fulfillment.ConfirmHolds`.
   - `issuing.worker.ts` — call `fulfillment.IssueTickets`.
   - `releasing-holds.worker.ts` — call `fulfillment.ReleaseHolds`
     (compensator).
   - `support-review.worker.ts` — no outbound work; terminal until
     a human pokes it via an admin endpoint.

5. **Webhook processor** — consumes `payment_webhook_inbox` rows and
   routes them to the saga based on event type. Idempotent via the
   inbox's unique constraint on the webhook event id.

6. **Idempotency middleware** for every gRPC method you expose and
   every REST POST. Reads/writes `idempotency_keys` (add that table
   if it doesn't exist — per the convention, one per service).

7. **Session GUC connection wrapper** — same pattern as identity-core.
   Every request pulls a connection, begins a tx, sets
   `app.tenant_id` and `app.user_id`, runs, commits, releases.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `states.test.ts` — EXPAND the existing file to cover every
  transition in the state machine. Every legal transition and every
  illegal transition (rejected as an error).
- `idempotency.test.ts` — EXPAND to cover the attempt-counter pattern.
  Simulate the orchestrator re-entering a state after a crash: assert
  that `last_saga_attempt` is incremented, that the key sent to
  fulfillment has the NEW attempt number, and that if fulfillment
  returns `was_already_*`, the orchestrator advances correctly.
- `hmac.test.ts` — expand to cover the payment-gateway webhook
  verifier: good signature, bad signature, skewed timestamp,
  duplicate event (inbox unique constraint).
- `saga/orchestrator.test.ts` — table-driven tests of every state's
  entry and exit actions against a fake fulfillment and fake
  payment-gateway.
- `saga/compensator.test.ts` — force each compensator to run and
  assert the expected calls + state transition.

### Integration tests (`tests/integration/`)
- `order-flow.test.ts` — against real Postgres + Redis: create a
  draft order, run the orchestrator through to `fulfilled`, assert
  the order state at every step and assert the audit log in
  `order_saga_events` has the right sequence of events with
  increasing `attempt_n`.
- `webhook-idempotency.test.ts` — submit the same payment webhook
  twice; assert exactly one state transition.
- `partial-issue-failure.test.ts` — force `IssueTickets` to return
  a partial success (some tickets issued, some not). Assert
  box-office calls `RevokeTickets` for the issued ones and files a
  `MANUAL_REVIEW` ticket via support-core, transitioning to
  `support_review`.
- `hold-expiry-sweep.test.ts` — advance fake time past
  `holds_expire_at` while in `awaiting_webhook`, assert the sweeper
  transitions to `releasing_holds` and calls `ReleaseHolds`.

### E2E scenarios (`tests/scenario/`)
- `e2e-reserved-order.test.ts` — full flow against REAL
  fulfillment-core and REAL payment-gateway (booted via root
  compose): create a buyer, place an order for a reserved seat,
  simulate the payment-gateway webhook for `succeeded`, assert
  tickets are issued, assert the order is `fulfilled`, assert
  fulfillment-core has seat status `issued` for the right seats.
- `e2e-ga-order.test.ts` — same but for a GA tier: assert the GA
  counter in fulfillment-core moves from `ga_held` to `ga_issued`.
- `e2e-payment-failed.test.ts` — place an order, simulate the
  webhook for `failed`. Assert box-office transitions to
  `releasing_holds`, calls `ReleaseHolds`, assert fulfillment
  releases the seats (status `available` again), assert order
  state `released`.
- `e2e-crash-recovery.test.ts` — kill the orchestrator mid-flight
  (between the remote call and the state write). Restart it. Assert
  the saga resumes correctly, fulfillment returns `was_already_*`,
  and the order ends in `fulfilled`.
- `e2e-double-submit.test.ts` — submit the same `POST /orders` with
  the same idempotency key twice. Assert exactly one order exists
  and the second request returns the same response body.

If any test needs a real fulfillment-core / payment-gateway and those
services' handlers aren't implemented yet, mark the test `test.skip`
with a TODO and flag it in your changelog.

## Done when

Everything in the shared preamble's "done" section is true, AND the
full saga walkthrough is covered by passing scenario tests. If the
scenario tests are skipped because of cross-service dependencies,
the changelog must list exactly what's needed from which other agent.
