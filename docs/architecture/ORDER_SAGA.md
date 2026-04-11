# Order Saga

The order saga is the single most-traced artifact in the repo. It is how a buyer's "checkout" click turns into issued tickets (or doesn't). It crosses three services — `box-office`, `payment-gateway`, and `fulfillment-core` — and has to survive every realistic failure mode: the buyer double-clicking pay, the payment webhook racing the browser redirect, the database going away between "payment succeeded" and "tickets issued", and refunds that themselves fail.

The state machine itself is documented in `services/box-office/docs/state-machines/ORDERS_STATE_MACHINE.md`. This doc explains the **decisions** behind that shape.

## Decision: orchestrated, not choreographed

The saga is **orchestrated** from `box-office`. There is an explicit module (`order-saga.ts`) that reads the current order state, decides the next step, calls the relevant participant via gRPC or REST, and writes the new state. `fulfillment-core` and `payment-gateway` are participants that expose idempotent operations; they do not subscribe to each other and they do not make decisions about orders.

The alternative — choreography via event bus — was rejected because it scatters the state machine across services, makes the "what happened to this order?" question a log-correlation exercise, and hides the one thing we most want candidates to read in round 1. Orchestration puts the state machine in one file, in one service, and makes every transition grep-able.

## Decision: `box-office` is the only writer of the `orders` table

`fulfillment-core` has no concept of an "order" as a financial object. It knows holds, confirmations, and tickets, keyed by an opaque `order_id` string that is meaningful only to `box-office`. It cannot and does not write to the `orders` table. This keeps the blast radius of every order-state mistake contained to one service and one module.

A useful way to read this: the saga's job is to take a buyer's intent and turn it into seat inventory + ticket rows + an audit trail, and the `orders` row is just the ledger the orchestrator keeps so it can recover from any interruption.

## Decision: `ConfirmHolds` and `IssueTickets` are two RPCs, not one

Fusing them would be simpler to call. We split them on purpose: after a successful payment webhook, the saga calls `ConfirmHolds` (which promotes the holds into a locked allocation) and then `IssueTickets` (which materialises the ticket rows). If the saga crashes between them, the recovery worker for `pending_resolution` only has to retry `IssueTickets` — which is cheaper, safer, and avoids the ambiguity of "did confirmation succeed or not?". Both RPCs are individually idempotent, so the retry is safe regardless.

## Decision: the payment webhook is the source of truth; the browser return is a view

The hosted payment page redirects the browser back to `box-office`'s return URL *and* fires a signed webhook to `box-office` — and those two events race. The webhook is authoritative. The return page reads current order state and shows "processing" if the webhook hasn't landed yet, polling until it does. This matches how Stripe Checkout actually behaves and prevents the classic bug of trusting a browser redirect that the buyer can trivially forge or replay.

## Decision: the "payment succeeded but our DB write failed" case gets its own state

This is the case everyone forgets. The webhook arrives, we charge the buyer successfully at the gateway, then our local transaction fails before we've issued tickets. The buyer's card is debited; we have nothing to show for it; a naive retry loop in the webhook handler will cause the gateway to retry its delivery and compound the problem.

We handle this explicitly:

1. On webhook-handler failure after the charge has succeeded, the order is moved to `pending_resolution` and a `resolve-order` BullMQ job is enqueued with retries.
2. The worker re-attempts `ConfirmHolds → IssueTickets`, both idempotent, as many times as the retry policy allows.
3. On final exhaustion, the worker refunds via the gateway, calls `ReleaseHolds`, files a ticket in `support-core` (category `PAYMENT_STUCK` or `MANUAL_REVIEW`), and moves the order to `failed_post_payment`.

`pending_resolution` is not "payment failed" — it is "we have the buyer's money and we owe them either tickets or a refund, and we're still deciding which". It is the most important state in the machine from a correctness standpoint, and the one candidates are most likely to miss in round 1.

## Decision: refunds are not auto-retried

If a refund RPC to `payment-gateway` fails, we do **not** retry in a loop. We file a `REFUND_FAILURE` ticket in `support-core` and stop. A human decides what to do next.

Reasons: (a) a hung refund is usually a sign the gateway is in an inconsistent state that retries will not heal, (b) repeated refund attempts can easily turn into double-refunds if the first one actually went through and we just didn't see the response, and (c) this is a deliberate "when not to retry" decision that we want candidates to find and defend or disagree with.

## Decision: every BullMQ worker reads current order state before acting

This is the single most important idempotency pattern in the repo. Any worker that wakes up to do something about an order — hold-expiry, payment polling, `pending_resolution` resolver, email sender, organizer webhook delivery — **re-reads the current order state** before acting. If the state has moved past what the job expected, the worker no-ops cleanly. The job never trusts its own enqueue-time snapshot of the world.

Example: a 10-minute hold-expiry job for order A fires. Between enqueue and execute, the buyer paid, the webhook landed, and the order moved to `issued`. The job reads the state, sees `issued`, and exits. It does not call `ReleaseHolds` on a now-issued order.

This pattern is what `IDEMPOTENCY.md` calls a "guard read". It is the thing AI code generators most reliably forget, which is why it is a seeded bug in the round-3 code-review exercise.

## Flow summary

1. **Checkout click** — `POST /orders/checkout` on `box-office`. Orchestrator creates the `orders` row in `pending`, calls `fulfillment-core.ReserveHolds` over gRPC with a 10-minute TTL, schedules a BullMQ hold-expiry job, moves order to `awaiting_payment`, returns a timer to the buyer.
2. **Pay click** — `POST /orders/{id}/pay`. Orchestrator calls `payment-gateway POST /v1/payment_intents` over REST, stores the `payment_intent_id`, returns the hosted URL. Browser redirects.
3. **Hosted page** — buyer submits. Gateway redirects browser back to `box-office/orders/{id}/return` **and** independently fires a signed webhook. These race; the webhook wins.
4. **Webhook receiver** — `POST /webhooks/payments` on `box-office`. Verifies HMAC, dispatches on outcome:
   * `success` → `ConfirmHolds` → `IssueTickets` → order `issued` → enqueue email + organizer-webhook jobs.
   * `success` but local DB write fails → `pending_resolution` + enqueue `resolve-order` (see decision above).
   * `failed` → `ReleaseHolds` → order `payment_failed`. The original 10-min hold-expiry will fire, see `payment_failed`, and no-op.
   * `pending` → order `payment_pending`, schedule a 24-hour long-expiry, schedule a 5-minute polling job. Resolution routes back into the success/failed paths. 24h unresolved → treat as failure.
5. **Return page** — `/orders/{id}/return` reads current state and either shows the tickets or "processing" + polls.

## Refund flow

Same orchestration machinery: `box-office` drives the state machine, calls `payment-gateway.POST /v1/refunds`, then calls `fulfillment-core.RevokeTickets`, and writes the final state. Empty `ticket_ids` on `RevokeTickets` means full refund; a non-empty list is the partial-refund extension (round 2 whiteboard exercise).

On refund failure: file a ticket in `support-core` and stop. See the decision above.
