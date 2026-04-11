# The order saga (box-office)

This is the centerpiece of the round-1 walkthrough. A candidate is asked
"walk me through what happens when a buyer redeems a ticket" and ends up
spelunking through this. Get this right.

## Where it lives
- Saga state: `box-office.orders` row, `state` column. The full state
  machine is defined as a TS enum in `services/box-office/src/saga/states.ts`
  (not yet implemented).
- Per-attempt log: `box-office.order_saga_events` (already in schema).
- Outbound side effects: gRPC calls to **fulfillment-core** and HTTP to
  **payment-gateway**. Box-office never touches fulfillment-core's
  tables directly.

## Locked invariants
- The `orders` table is owned by box-office. Fulfillment-core does NOT
  read it. There is no FK from anything in fulfillment to it.
- Every state transition is logged in `order_saga_events` with
  `attempt_n` so we can see retries in the audit log.
- Idempotency keys for fulfillment-core RPCs are formatted as
  `{op}:{order_id}:{attempt_n}`. The orchestrator picks the next
  `attempt_n` from `orders.last_saga_attempt`.
- Every fulfillment-core mutating RPC returns a `was_already_*` boolean.
  The orchestrator treats `was_already_X = true` as "we already did this
  on a previous attempt, advance the saga".
- The reserved-vs-GA branch lives in fulfillment-core, not box-office.
  Box-office passes either `seat_ids` or `ga_quantity` in the
  `HoldItem` and lets fulfillment route.

## State machine
```
draft
  └─ on submit ──────────────► holds_pending
holds_pending
  ├─ ReserveHolds ok ────────► payment_pending
  └─ ReserveHolds err ───────► failed_holds (terminal, refund N/A)
payment_pending
  ├─ payment_intent created ─► awaiting_webhook
  └─ payment-gateway 5xx ────► holds_pending (retry, n+1)
awaiting_webhook
  ├─ webhook 'succeeded' ────► confirming
  ├─ webhook 'failed' ───────► releasing_holds (compensator)
  └─ holds_expire_at hit ────► releasing_holds (sweep)
confirming
  ├─ ConfirmHolds ok ────────► issuing
  └─ ConfirmHolds err ───────► support_review (file ticket)
issuing
  ├─ IssueTickets ok ────────► fulfilled (terminal)
  └─ IssueTickets err ───────► support_review
releasing_holds
  ├─ ReleaseHolds ok ────────► released (terminal)
  └─ ReleaseHolds err ───────► support_review
support_review
  └─ manual ─────────────────► fulfilled | released
```

## Compensators
A compensator is what runs when we need to undo a step. Two of them
matter:

1. **payment failed → release holds.** `awaiting_webhook` receives a
   `payment_failed` webhook. Transition to `releasing_holds`, call
   `fulfillment.ReleaseHolds(order_id, attempt_n+1)`. On success,
   terminal `released`.
2. **issue tickets failed → revoke any partials + file support ticket.**
   If `IssueTickets` returns a partial-success (some tickets issued,
   some not) we call `fulfillment.RevokeTickets` for the issued ones,
   then file a `MANUAL_REVIEW` ticket via support-core. Don't refund
   automatically — that's a human decision.

## Idempotency, in detail
The orchestrator computes the next attempt number once per state entry,
not once per call. Concretely:

```ts
// pseudo
async function enterState(orderId, newState) {
  const order = await tx.orders.lockForUpdate(orderId);
  order.last_saga_attempt += 1;
  order.state = newState;
  await tx.commit();
  return order.last_saga_attempt;
}
```

Every gRPC call that exits this state uses that attempt number in its
idempotency key. If the BullMQ worker crashes after the call but before
recording the response, the next worker re-enters the same state (state
unchanged in DB), bumps `last_saga_attempt` again, and calls again with
a NEW key — fulfillment-core sees a new key, runs the operation, and
returns either fresh state or `was_already_X = true` (because the seat
status already reflects the prior call).

This is the trap: **incrementing the attempt counter on retry is
intentional**, because the request body might have changed (e.g. we
added a seat). Idempotency-key-on-the-old-attempt is not a replay of
THIS call — it's a replay of a different call with the old body. Don't
read fulfillment-core's idempotency_keys to "skip" the call; let
fulfillment-core decide via `was_already_X`.

## What candidates miss in round 1
- The `orders` table is in box-office, not fulfillment-core. They look
  for it in fulfillment first.
- The reserved/GA branch in `HoldItem` (seat_ids OR ga_quantity).
- That `payment-gateway` is a real service with its own DB and HMAC
  webhooks, not a mock.
- That box-office never calls fulfillment-core on the redemption path —
  redemption goes through scanner-ingest, which writes a redemption row
  and pushes back to fulfillment-core via `RecordRedemption`.

## Implementation order suggestion
1. Wire up the gRPC client stubs from box-office to fulfillment-core.
2. Implement `ReserveHolds` end-to-end (box-office side + fulfillment
   side, including the reserved/GA branch). Get round-1 walkthrough
   working before anything else.
3. Then payment_intent creation against payment-gateway.
4. Then the webhook receiver and the `awaiting_webhook → confirming`
   transition.
5. Then `ConfirmHolds` and `IssueTickets`.
6. Compensators last.
