# Idempotency

Turnstyle has three distinct idempotency stories, and they are easy to conflate. This doc separates them, explains the decision behind each, and documents the one rule that ties them together: **every BullMQ worker reads current state before acting**.

## The three stories

1. **Synchronous RPC idempotency.** When `box-office` calls `fulfillment-core.ConfirmHolds` twice with the same key — because the first call's response was lost to a network blip — the second call must not confirm twice. This is the classic case.
2. **State-sync idempotency.** When `identity-core` pushes the same `SyncTenant` twice (or pull-reconciliation replays it), the receiver must not duplicate. This is handled by the `(entity_id, version)` upsert rule documented in `STATE_SYNC.md`.
3. **Background job idempotency.** When a BullMQ worker wakes up holding a job enqueued minutes or hours ago, the world may have moved. The job must decide whether the action it was asked to take is still meaningful, and no-op if it isn't.

These stories use different mechanisms. Conflating them is the most common mistake we expect candidates (and AI tools) to make.

## Decision: idempotency keys are orchestrator-generated and include `attempt_n`

Every mutating RPC carries a `RequestContext.idempotency_key`. Format:

```
<op>:<entity_id>:<attempt_n>
```

For example, `confirm:order_abc123:2` is the second attempt at confirming holds for order `abc123`. The attempt counter is incremented by the orchestrator — not the receiver — whenever the orchestrator decides it is making a new logical attempt, as opposed to blindly retrying a previous attempt whose response was lost.

Why include `attempt_n` at all? Because it lets receivers distinguish two cases:

* **"I am retrying because I did not hear back"** — same `attempt_n`. Receiver looks up the stored result and returns it, with an `IDEMPOTENT_REPLAY` signal. The response is whatever it was the first time.
* **"I am making a fresh attempt because my last attempt is known-bad"** — incremented `attempt_n`. Receiver treats this as a new request. This matters when the orchestrator's recovery worker decides to re-drive an operation after a failure.

Without `attempt_n` you end up conflating these two, and either (a) receivers refuse fresh-but-valid retries, or (b) receivers happily double-apply because they cannot tell that what looks like a retry is actually a fresh attempt.

## Decision: receivers store the full result, not just the fact of receipt

On the receiver side, the idempotency table is keyed by `idempotency_key` and stores the full response payload. On replay we do not recompute; we return exactly what we returned the first time. Recomputing on replay is a subtle footgun: if the underlying state has drifted, a recomputed result can differ from the original, and callers end up with two different "answers" to the same key. Store the answer.

We also attach an `ErrorDetail` with code `IDEMPOTENT_REPLAY` to the gRPC trailer on replayed responses, and set the `was_already_*` boolean on the response body. Callers that care about the distinction can read either. Most callers don't need to — they treat a replay as a success and move on.

## Decision: every BullMQ worker does a guard read

This is the rule that ties the three stories together and the single most important pattern in the repo.

**Rule:** when a background job wakes up to act on an order, a tenant, a hold, a payment intent, or a ticket, it re-reads the current state of that entity before doing anything. If the state has moved past what the job expected, the job no-ops cleanly.

Concrete examples from the order saga:

* Hold-expiry job for order A fires 10 minutes after enqueue. Between enqueue and execute, the buyer paid and tickets were issued. Worker reads the current state, sees `issued`, exits without calling `ReleaseHolds`.
* `resolve-order` worker for an order in `pending_resolution` wakes up. Another attempt has already resolved the order to `issued`. Worker reads, sees `issued`, exits.
* Payment-pending polling job fires 5 minutes after enqueue. The webhook has since landed and moved the order to `payment_failed`. Worker reads, sees `payment_failed`, exits.

In every case the worker trusts the current state of the database, not its own enqueue-time snapshot of the world. Without this rule, every state transition would need to worry about every job in the queue that might still act on the old state, and the saga becomes impossible to reason about.

## Why this matters for interviews

AI code generators forget the guard read pattern with striking reliability. They will write a BullMQ worker that happily acts on the parameters it was enqueued with, never re-reading. In round 3 of the interview loop, the ~150-line seeded PR includes exactly this bug: a worker that releases holds without checking whether the order has already been issued. Candidates who catch it, explain why it matters, and can write the one-line fix are exactly who we want to hire.
