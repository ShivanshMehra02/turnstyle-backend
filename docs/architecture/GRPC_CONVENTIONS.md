# gRPC Conventions

This doc is the short version of how every gRPC surface in Turnstyle is shaped. The canonical reference is `common.proto`; this doc is the prose that explains it.

## RequestContext on every mutating call

Every mutating RPC takes a `RequestContext` as its first field. It carries:

* `tenant_id` — the RLS scope. Required except on a handful of explicitly-documented platform-global calls (`UpsertBuyer`, `GetBuyer`).
* `actor_id` — the principal making the call, in free-form string shape, typically `user:<uuid>`, `service:<name>`, or `system:<job>`. Used for audit and for authorization decisions inside the receiver.
* `correlation_id` — a trace id propagated across hops. Callers generate one if they don't already have one.
* `idempotency_key` — `<op>:<entity_id>:<attempt_n>`. See `IDEMPOTENCY.md`.

Read RPCs take a `RequestContext` too, but only `tenant_id` and `correlation_id` are meaningful on them.

## `version` on every mutable entity

Every persisted entity carries a monotonic `version: int64`. It is incremented by the writer on every successful mutation. Two things use it:

1. **Optimistic concurrency** — mutation requests that support it take an `expected_version` and return `VERSION_CONFLICT` if it is stale.
2. **State-sync upsert rule** — receivers of `Sync*` calls upsert iff the incoming `version` is strictly greater than the locally-stored version.

The same field does both jobs because they are the same idea: "the caller has a view of the world, here is how recent that view is, the server decides whether to accept the mutation based on that".

## Errors: gRPC status + structured `ErrorDetail`

Transport-level errors use gRPC status codes in the usual way. On top of that, every non-OK response carries an `ErrorDetail` in the status trailer with:

* `code` — a `turnstyle.common.v1.ErrorCode` enum. Finer-grained than gRPC status. Includes things like `SEAT_ALREADY_HELD` and `ORDER_STATE_TRANSITION_NOT_ALLOWED`.
* `message` — human-readable, for logs and error pages. Never parsed.
* `field` — optional path to the offending field, for validation errors.
* `original_result_ref` — on `IDEMPOTENT_REPLAY`, an opaque handle the caller can use to fetch the original result. Most RPCs inline the original result on the response body instead; this field is a fallback.

## Idempotent replays: both a trailer signal and a body boolean

When a receiver recognises a request as a replay of a previous successful call, it does two things:

1. Returns the stored response payload on the wire, including all the fields the original call returned.
2. Sets the appropriate `was_already_*` boolean on the response body (`was_already_reserved`, `was_already_confirmed`, `was_already_issued`, etc.) **and** attaches an `ErrorDetail` with code `IDEMPOTENT_REPLAY` to the trailer.

Callers can read either signal. Most callers read neither and just consume the response as success, which is the correct behaviour for the common case. Callers that care — the order saga orchestrator, for example, when deciding whether to advance a state machine — read the boolean on the body.

## Pagination

`PageRequest { page_size, page_token }` in, `PageResponse { next_page_token }` out. Tokens are opaque and server-defined; callers do not parse them. Default `page_size` is 50 where unspecified.

## Money

Money is always `Money { minor_units: int64, currency_code: string }`. Never a float. Minor units are whatever the currency's smallest indivisible unit is — paise for INR, cents for USD. Signed, so refunds and adjustments are natural.

## Per-service duplication of proto files

Each service holds its own copy of the proto files it needs in `services/{svc}/proto/{client,server,common}`. `common.proto` is duplicated into every service's `proto/common/`. Server protos go in `proto/server/`, client protos (the ones this service calls out to) go in `proto/client/`.

This is deliberate duplication. The goal is that any service can be extracted into its own repository without a shared-package dependency. A sync script (to be written later) keeps the copies aligned; until then, if you change a proto, update every copy by hand and note it in the commit message.
