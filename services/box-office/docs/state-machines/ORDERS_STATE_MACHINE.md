# Orders State Machine

This is the authoritative statement of the states an order can be in, the transitions between them, and who writes each transition. The saga prose lives in `backend/docs/architecture/ORDER_SAGA.md`; this document is just the machine.

**Single writer:** every row in this table is a transition written by `box-office`. `fulfillment-core` never writes to the `orders` table. `payment-gateway` never writes to the `orders` table. The order state machine is the private business of `box-office`'s `order-saga.ts` module.

## States

| State | Meaning |
|---|---|
| `pending` | Row just created; no holds yet. Transient. |
| `awaiting_payment` | Holds have been reserved by `fulfillment-core`. Buyer has not clicked pay yet. 10-minute hold TTL is ticking. |
| `payment_pending` | Buyer submitted payment; gateway returned `pending`. We are waiting for the webhook or the polling loop to resolve it. 24-hour long-expiry is ticking. |
| `payment_succeeded` | Webhook confirmed success. Transient — the saga immediately attempts `ConfirmHolds` → `IssueTickets`. |
| `payment_failed` | Webhook confirmed failure, or the `payment_pending` 24h expiry fired without resolution. Terminal-ish (buyer can start a new order, but this row is done). |
| `issued` | `ConfirmHolds` and `IssueTickets` both succeeded. Tickets exist. The happy terminal. |
| `pending_resolution` | Webhook said success but our local DB write failed somewhere between `payment_succeeded` and `issued`. The buyer's money has moved; we owe them either tickets or a refund, and we are still deciding. A `resolve-order` BullMQ worker is retrying. |
| `failed_post_payment` | `pending_resolution` exhausted its retries. The worker refunded via the gateway, released holds, and filed a support ticket. Terminal. |
| `refund_requested` | An authorised refund is in flight. |
| `refunded` | Refund succeeded, tickets revoked. Terminal. |

## Transitions

Read each row as: *in state X, when trigger Y happens, the saga writes state Z after running action W*.

| From | Trigger | Action (by `box-office`) | To |
|---|---|---|---|
| — | `POST /orders/checkout` | create row | `pending` |
| `pending` | (immediately) | `fulfillment-core.ReserveHolds`, schedule 10-min hold-expiry job | `awaiting_payment` |
| `awaiting_payment` | `POST /orders/{id}/pay` | `payment-gateway.POST /v1/payment_intents`; store intent id; return hosted URL | `awaiting_payment` (unchanged) |
| `awaiting_payment` | 10-min hold-expiry fires and order is still here | `fulfillment-core.ReleaseHolds` | `payment_failed` |
| `awaiting_payment` | webhook: `success` | (see `payment_succeeded` row below; this is the compound success path) | `payment_succeeded` → `issued` |
| `awaiting_payment` | webhook: `failed` | `fulfillment-core.ReleaseHolds` | `payment_failed` |
| `awaiting_payment` | webhook: `pending` | schedule 24h long-expiry, schedule 5-min polling job | `payment_pending` |
| `payment_pending` | polling / webhook: `success` | proceed as per `payment_succeeded` path | `payment_succeeded` → `issued` |
| `payment_pending` | polling / webhook: `failed` | `fulfillment-core.ReleaseHolds` | `payment_failed` |
| `payment_pending` | 24h long-expiry fires unresolved | treat as failure: `fulfillment-core.ReleaseHolds`, file ticket | `payment_failed` |
| `payment_succeeded` | (immediately) | `fulfillment-core.ConfirmHolds` → `fulfillment-core.IssueTickets`; enqueue email + organizer-webhook jobs | `issued` |
| `payment_succeeded` | local DB write failed mid-path | enqueue `resolve-order` worker with retries | `pending_resolution` |
| `pending_resolution` | worker retry succeeds | `ConfirmHolds` → `IssueTickets` (both idempotent) | `issued` |
| `pending_resolution` | worker exhausts retries | `payment-gateway.POST /v1/refunds`; `fulfillment-core.ReleaseHolds`; `support-core.FileTicket(category=PAYMENT_STUCK)` | `failed_post_payment` |
| `issued` | `POST /orders/{id}/refund` (full) | `payment-gateway.POST /v1/refunds` | `refund_requested` |
| `issued` | `POST /orders/{id}/refund` (partial, round-2 extension) | `payment-gateway.POST /v1/refunds` with partial amount | `refund_requested` |
| `refund_requested` | refund webhook / API success | `fulfillment-core.RevokeTickets` | `refunded` |
| `refund_requested` | refund failure | `support-core.FileTicket(category=REFUND_FAILURE)`; **do not retry** | `refund_requested` (stays; human intervenes) |

## Terminal states

`issued` (happy), `payment_failed`, `failed_post_payment`, `refunded`. The saga does not transition out of any of these except `issued → refund_requested` when a human or the buyer asks for a refund.

## Guard reads on every background worker

Every BullMQ worker that acts on an order — hold-expiry, payment polling, `resolve-order`, email sender, organizer-webhook delivery — reads the current order state before doing anything. If the state has moved past what the job expected, the worker exits cleanly. See `backend/docs/architecture/IDEMPOTENCY.md` for why.

Concretely:

* Hold-expiry worker for order A: if state is not `awaiting_payment`, exit.
* Payment polling worker: if state is not `payment_pending`, exit.
* `resolve-order` worker: if state is not `pending_resolution`, exit.
* Email sender: if state is not `issued`, exit.

## Invariants

1. **`box-office` is the only writer of the `orders` table.** No other service has write access.
2. **Every transition is written after the side-effecting RPC has returned successfully** (or, in the `pending_resolution` case, after we have captured the failure in a recoverable place). We do not write "issued" and then call `IssueTickets`; we call `IssueTickets` and then write "issued".
3. **`pending_resolution` is the only state that can follow a successful payment**, other than `issued`. If you find a code path that can leave an order in `awaiting_payment` after a successful webhook, that is a bug.
4. **Refund failures file a ticket and stop.** No auto-retry loop on refunds. This is deliberate — see `ORDER_SAGA.md`.
