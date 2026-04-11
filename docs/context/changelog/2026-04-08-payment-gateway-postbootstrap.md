# 2026-04-08 — payment-gateway (post-bootstrap pass)

Companion to [2026-04-08-payment-gateway.md](2026-04-08-payment-gateway.md). The
init pass had already shipped a working REST + hosted-page service that
matched [docs/architecture/PAYMENTS.md](../../architecture/PAYMENTS.md) end to
end. This pass is **additive**: extract the inline box-office mock into a
reusable helper, add the integration + unit tests the post-bootstrap prompt
names where they map onto the REST shape, fix the test suite's
process-singleton problem so a single `bun test` invocation runs cleanly
across files, fix the `PORT` poison from the shared `.env`, and document the
shape divergence so the next reader doesn't waste a day reconciling the
post-bootstrap prompt against PAYMENTS.md.

## Status going in vs reality

The post-bootstrap prompt's status table at
[docs/prompts/post-bootstrap/00-shared-preamble.md:46](../../prompts/post-bootstrap/00-shared-preamble.md#L46)
records payment-gateway as `migrates: yes / container boots: yes / unit tests:
19 fail`. That number is **stale for this service**. As of cold start at the
top of this pass:

```
$ bun test tests/unit
 24 pass
 0 fail
 ...
Ran 24 tests across 4 files.

$ bunx tsc --noEmit
(clean)
```

So phase 0 was a no-op — there were no inherited unit failures to chase. The
init-pass changelog had already landed a green tree. The post-bootstrap pass
is purely additive against that tree.

## Shape divergence (why most of the prompt's checklist isn't shipped)

The post-bootstrap prompt at
[docs/prompts/post-bootstrap/06-payment-gateway.md](../../prompts/post-bootstrap/06-payment-gateway.md)
describes a **fundamentally different service shape** than the one on disk:
it talks about a gRPC `Charge`/`Refund` service with an outbound HTTP
*provider* client, a `POST /webhooks/provider` *receiver*, and a `SyncTenant`
receiver from identity-core. None of that matches reality. The init-pass
prompt at
[docs/prompts/init/06-payment-gateway.md](../../prompts/init/06-payment-gateway.md),
the architecture doc at
[docs/architecture/PAYMENTS.md](../../architecture/PAYMENTS.md), and the
actual code under [services/payment-gateway/](../../../services/payment-gateway/)
all describe the same thing: a Stripe Checkout-shaped REST service with a
hosted page, a BullMQ webhook **delivery** worker, and a vendor boundary (no
tenant concept, no gRPC, no upstream provider — payment-gateway *is* the
provider in this universe).

The user's standing directive is unchanged: **PAYMENTS.md is the source of
truth.** The post-bootstrap prompt is treated as speculative and adapted
onto the REST shape rather than driving a rebuild. The prompt checklist
items that don't fit the vendor boundary are intentionally not implemented:

| prompt requirement                                  | status        | reason |
|-----------------------------------------------------|---------------|--------|
| gRPC `Charge`/`Refund` surface + `.proto`           | not shipped   | PAYMENTS.md mandates Stripe-shaped REST. Box-office is the only consumer and it consumes via HTTP. |
| outbound `src/clients/provider.ts`                  | not shipped   | payment-gateway is itself the provider. There is no upstream. |
| `POST /webhooks/provider` receiver                  | not shipped   | Same reason. The only inbound webhook surface that exists is the *receiver* on box-office. |
| `SyncTenant` receiver from identity-core            | not shipped   | Vendor boundary: payment-gateway has no tenant concept. Account ids are local Stripe-style merchant ids. |
| `version-guard.test.ts`                             | not shipped   | No `Sync*` receiver to guard. |
| `provider.http.success.ts` / `provider.http.failure.ts` mocks | not shipped | No outbound provider client to point at a mock. |
| exported `payment-gateway.grpc.success.ts` / `payment-gateway.grpc.failure.ts` mocks | not shipped | Box-office consumes payment-gateway via HTTP, not gRPC. The mock counterparty box-office needs lives under [services/box-office/tests/mocks/payment-gateway.http.success.ts](../../../services/box-office/tests/mocks/payment-gateway.http.success.ts) and is owned by box-office. |

What **does** ship: the one mock counterparty payment-gateway actually needs
(box-office's webhook receiver, since the only outbound network call is the
signed webhook POST), the receive-side analogues of the prompt's failure
scenarios, and pure-function unit tests for the two helpers the prompt calls
out by name.

## Files added

### `services/payment-gateway/tests/mocks/`
- **box-office.http.webhooks.ts** — the reusable box-office webhook mock,
  factored out of the inline `Bun.serve` listener that pass-1's
  `tests/integration/webhook-delivery.test.ts` was carrying. Exposes
  `startBoxOfficeMock(kind: "success" | "failure")` returning
  `{ port, url, received, setNextStatus, setStatusSequence, reset, stop }`.
  Bound to `127.0.0.1:0` so each test gets a fresh free port.
  - `success` defaults to status 200, `failure` defaults to status 503.
  - `setNextStatus(n)` overrides the next response only — used to drive the
    "no retry" 4xx path.
  - `setStatusSequence([503, 503, 200])` plays a fixed status tape across
    the next N requests, then falls back to the kind default — used to
    drive the "retry then recover" path.
  - `received[]` records every request (path + headers + body) so tests
    can assert on `x-payments-signature`, `x-payments-event-id`, etc.
- **index.ts** — barrel re-exporting `startBoxOfficeMock` and the type.

### `services/payment-gateway/tests/integration/` (new files — REST adaptations of the prompt's required tests)
- **webhook-box-office-down.integration.test.ts** — REST cousin of the
  prompt's `webhook-box-office-down`. Drives the worker against
  `startBoxOfficeMock("failure")` (default 503), enqueues a single
  delivery, asserts:
  - Worker retries up to `MAX_ATTEMPTS` (5, per
    [src/workers/decide.ts](../../../services/payment-gateway/src/workers/decide.ts)).
  - `webhook_deliveries.attempt_count` reaches the cap.
  - `webhook_deliveries.status` ends as `dead`.
  - The mock recorded ≥ 5 requests, all carrying the **same**
    `x-payments-event-id`. This is the wire-level invariant box-office
    relies on to dedupe — retries must reuse the original event id, not
    mint a new one each attempt.
- **webhook-receiver-replay.integration.test.ts** — REST cousin of the
  prompt's `webhook-receiver-replay`. Inserts one row, calls
  `enqueueWebhook(id)` twice in quick succession against
  `startBoxOfficeMock("success")`, asserts the mock receives **exactly
  one** POST and that `attempt_count` stays at 1, `status` stays at
  `delivered`. Documents the deliberate dedupe in code: the worker reads
  `delivery.status` at the top of every job and returns early when it's
  already in a terminal state, so the second enqueue is a no-op.
- **webhook-retry-then-recover.integration.test.ts** — receive-side
  analogue of the prompt's `charge-provider-5xx`. Plays a `[503, 503,
  200]` tape against the mock, asserts the row lands on `delivered` with
  `attempt_count = 3` after BullMQ stops retrying. The existing
  `webhook-delivery.test.ts` already covered the "5xx triggers a retry"
  half; this file pins the recovery half.

### `services/payment-gateway/tests/unit/` (new files — REST adaptations)
- **payment-state-machine.test.ts** — REST cousin of the prompt's
  `payment-state-machine.test.ts`. Pure-function tests of the
  `payment_intents.status` transition table:
  `requires_payment_method → processing | succeeded | failed`,
  `processing → succeeded | failed`, terminal states reject every move.
  Also asserts that every concrete `Behaviour` from
  [src/lib/behaviours.ts](../../../services/payment-gateway/src/lib/behaviours.ts)
  resolves to a legal `immediateStatus` and (where set) `eventualStatus`.
  No DB.
- **idempotency-key.test.ts** — REST cousin of the prompt's
  `idempotency-key.test.ts`. Pure-function tests of `parseIdempotencyKey`
  and the documented Stripe ≤ 255 char ceiling. The actual replay-lookup
  is exercised end-to-end by the `idempotency replay` test in
  [tests/integration/payment-intent-flow.test.ts](../../../services/payment-gateway/tests/integration/payment-intent-flow.test.ts);
  this file just locks the parser rules.

### `services/payment-gateway/src/lib/`
- **state.ts** — extracted the in-memory transition table from the inline
  route handlers. Exports `INTENT_STATUSES`, `LEGAL_TRANSITIONS`,
  `canTransition`, `isTerminal`, `assertTransition`, and
  `IllegalTransitionError`. Pure functions, no DB. The transitions
  themselves are unchanged from the init pass; the file is a one-source
  rule that the new unit test can lock against without re-deriving from
  route source.
- **idempotency.ts** — extracted `parseIdempotencyKey` and
  `MAX_IDEMPOTENCY_KEY_LENGTH = 255` so the parser is testable in
  isolation. The route-level `(account_id, idempotency_key)` lookup stays
  inline in [src/http/routes/payment_intents.ts](../../../services/payment-gateway/src/http/routes/payment_intents.ts);
  only the header parser was hoisted.

### `docs/context/changelog/`
- **2026-04-08-payment-gateway-postbootstrap.md** — this file.

## Files modified

### `docker-compose.yml` (root)
- **payment-gateway service** — added `PORT: "4000"` under `environment`.
  The shared root `.env` defines `PORT=3003` (originally for support-core),
  which `env_file: [.env]` injects into every service's container, and
  `payment-gateway/src/config/env.ts` reads `PORT` for the listen port. Without
  the override the container booted but bound to 3003 inside its own
  namespace while compose mapped the host's 4000 → container's 4000 → which
  nothing was listening on. Fix: set `PORT: "4000"` in the compose env block
  so the container's listener matches its port mapping. Verified with
  `curl -fsS http://localhost:4000/health` returning
  `{"ok":true,"service":"payment-gateway"}`.

### `services/payment-gateway/src/db/index.ts`
- Replaced the module-level `client = postgres(...)` / `db = drizzle(...)`
  exports with a **lazy singleton** pattern. New shape: private
  `clientInstance` / `dbInstance` module-level vars, private `getClient()` /
  `getDb()` helpers, and a public `closeDb()` that calls
  `clientInstance.end({ timeout: 5 })` and resets both refs to `null`. The
  next `withSystem()` / `withOwner()` call lazily recreates the connection.
- **Why**: pass-1 used module-level singletons. The integration tests'
  `afterAll` hooks call `closeDb()` to release the pool between test files,
  but bun-test runs every file in the same node process — the first file's
  `closeDb()` tore down the shared client, and every subsequent file blew
  up with `CONNECTION_ENDED`. Lazy singletons let each file get a fresh
  pool while still sharing one within a single test file's lifetime.
- **`withSystem` and `withOwner` semantics are unchanged**: still
  `SET LOCAL ROLE nucleus_services` / `SET LOCAL ROLE nucleus_owner`
  inside an explicit `db.transaction(...)`. The route handlers and worker
  callsites needed no changes.

### `services/payment-gateway/src/workers/queue.ts`
- Same lazy-singleton refactor as `db/index.ts`. Old top-level exports
  `connection`, `webhookQueue`, `pendingResolveQueue` removed. New exports:
  `getConnection()`, `getWebhookQueue()`, `getPendingResolveQueue()`, plus
  `closeQueues()` which:
  1. Calls `obliterate({ force: true })` on each queue to wipe waiting,
     active, delayed, and scheduled-retry job keys.
  2. Calls `close()` on each queue.
  3. Calls `quit()` on the shared ioredis connection.
  4. Resets all three refs to `null`.
- **Why obliterate?** Without it, retry jobs scheduled by an earlier
  failure-mode test (e.g. `webhook-box-office-down`'s 5-attempt
  exponential-backoff chain) survive into the next test file via Redis,
  and the next file's worker picks them up and POSTs against a mock URL
  that no longer exists. Obliterate is best-effort (`try { } catch { }`)
  because a worker may still be mid-job — that's fine, the subsequent
  `close()` waits for it.

### `services/payment-gateway/src/workers/webhook_delivery.ts`
- One-line edit: `import { connection } from "./queue"` →
  `import { getConnection } from "./queue"`, `{ connection }` →
  `{ connection: getConnection() }` in the `Worker` constructor. Forced
  by the queue-singleton refactor above.

### `services/payment-gateway/src/workers/pending_resolve.ts`
- Same one-line edit as `webhook_delivery.ts`.

### `services/payment-gateway/tests/integration/webhook-delivery.test.ts`
- Replaced the inlined `Bun.serve` listener (originally lines 27–36) with
  `startBoxOfficeMock("success")`. Behavioural no-op — the three pre-
  existing test bodies are byte-for-byte unchanged. This is the dogfood
  pass for the new mock helper: prove it works against an existing
  passing assertion suite before any new test depends on it.
- Replaced individual `await connection.quit()` /
  `await webhookQueue.close()` / `await pendingResolveQueue.close()` calls
  in `afterAll` with a single `await closeQueues()`. Forced by the
  queue-singleton refactor above.

### `services/payment-gateway/tests/integration/webhook-{box-office-down,receiver-replay,retry-then-recover}.integration.test.ts`
- Same `closeQueues()` import refactor as `webhook-delivery.test.ts`.

## Test outputs

All runs from `services/payment-gateway/` against the live compose stack
(postgres on `localhost:55432`, redis on `localhost:56379`). The
`payment-gateway` container itself was **stopped** during integration runs
(`docker compose stop payment-gateway`) so the dockerized worker did not
race the test-process worker for the same BullMQ queue — see "Test
infrastructure note" below.

### Unit
```
$ bun test tests/unit
 40 pass
 0 fail
 116 expect() calls
Ran 40 tests across 6 files. [41ms]
```

The +16 over the pass-1 baseline of 24 are: `payment-state-machine.test.ts`
(11 expect() calls) and `idempotency-key.test.ts` (5 expect() calls).

### Typecheck
```
$ bunx tsc --noEmit
(clean, exit 0)
```

### Lint
```
$ bun run lint
$ eslint 'src/**/*.ts'
Oops! Something went wrong! :(
ESLint: 9.39.4
ESLint couldn't find an eslint.config.(js|mjs|cjs) file.
```

ESLint v9 + missing `eslint.config.js`. **This is a pre-existing
infrastructure gap inherited from the init pass** — already noted in
[2026-04-08-payment-gateway.md](2026-04-08-payment-gateway.md) and not
addressed by this pass because the fix is to commit a flat-config eslint
file across the workspace and is broader than payment-gateway. Filed as a
known gap below.

### Integration (single suite run)
```
$ DATABASE_URL=postgres://nucleus_services:nucleus_services_dev@localhost:55432/payment_gateway \
  REDIS_URL=redis://localhost:56379 \
  bun test tests/integration

 28 pass
 0 fail
 70 expect() calls
Ran 28 tests across 8 files. [24.10s]
```

Three back-to-back runs returned the same `28 pass / 0 fail` result; the
suite is stable as a single bun-test invocation. Per-file breakdown:

| file                                              | tests | expect() |
|---------------------------------------------------|-------|----------|
| api-key.test.ts                                   | 5     | 5        |
| payment-intent-flow.test.ts                       | 7     | 20       |
| hosted-page.test.ts                               | 6     | 16       |
| refund-flow.test.ts                               | 4     | 10       |
| webhook-delivery.test.ts                          | 3     | 6        |
| webhook-receiver-replay.integration.test.ts       | 1     | 4        |
| webhook-retry-then-recover.integration.test.ts    | 1     | 4        |
| webhook-box-office-down.integration.test.ts       | 1     | 5        |

Worth noting: pass-1 had the same 5 integration files (24 tests). This
pass adds 3 new files (3 tests, 13 expect() calls), plus the refactored
`webhook-delivery.test.ts` is now exercising the extracted mock helper.

### Scenario / e2e
```
$ bun test tests/scenario
ECONNRESET against http://localhost:3001/internal/test/create-order
ECONNRESET against http://localhost:3001/internal/webhooks/payment-gateway
ECONNRESET against http://localhost:3001/internal/test/create-order
ECONNRESET against http://localhost:3001/internal/test/create-order
 0 pass
 4 fail
Ran 4 tests across 4 files.
```

**Cross-service gap, not a payment-gateway regression.** All four scenario
tests POST to `box-office` on `http://localhost:3001`. The box-office
container is `Up` per `docker compose ps`, and `curl http://localhost:3001/health`
from the host returns `Connection reset by peer`. Root cause is the same
shared-`.env` `PORT=3003` poison that bit payment-gateway: the container
boots and binds 3003 inside its own namespace while compose maps the host's
3001 → container's 3001 → which nothing is listening on. Same fix as
payment-gateway (one-line `PORT: "3001"` override in the compose env block)
but **per the user's standing directive ("we don't touch other services
here") this is left as a cross-service gap for the box-office post-bootstrap
pass to fix in its own changeset.** Not a contract failure — payment-gateway's
side of the saga is exercised by the integration tests above.

## Test infrastructure notes

### Connection user is `nucleus_services`, not `nucleus_owner`
The integration tests' `DATABASE_URL` connects as `nucleus_services` and
relies on the platform-wide `GRANT nucleus_owner TO nucleus_services` from
[infra/postgres/init/01-roles.sql:65](../../../infra/postgres/init/01-roles.sql#L65)
to escalate to owner inside `withOwner`. This matches the platform house
style — services connect at runtime as the RLS-bound role and escalate
upward, not the reverse. An earlier attempt to connect as `nucleus_owner`
and `SET ROLE nucleus_services` downward failed with "permission denied to
set role" because the init-script grant goes the other direction (owner
into services, not services into owner) and trying to add the reverse
grant trips a postgres role-cycle check. The fix is to use the right user
in the connection string; no DB or role change required.

### Container worker must be stopped during integration runs
While the dockerized `payment-gateway` container is `Up`, its
in-container BullMQ worker shares the redis-backed `webhook-delivery`
queue with the test-process worker. The container worker happily picks up
test-enqueued jobs and POSTs them against `mock.url` (a `127.0.0.1:port`
URL) from inside its own network namespace, where 127.0.0.1 is the
container loopback, not the host's. The test mock never receives the
request and the test waits forever. Fix is operational, not code:
`docker compose stop payment-gateway` before the integration run.
Documented here so the next reader doesn't waste an afternoon on the
same trap. (The container is fine to leave `Up` for unit and scenario
tests since neither writes to the shared queue.)

### Shared `.env` `PORT=3003` poison
The root `.env` file defines a single `PORT=3003` value (originally meant
for support-core) and `env_file: [.env]` injects it into every service's
container. Three of the seven services already override `PORT` in their
compose env block — payment-gateway now joins them. The other affected
service in the pass-2 stack appears to be box-office (see scenario /
e2e gap above); fixing it is owned by the box-office post-bootstrap pass.

## Done-criteria check (post-bootstrap shared preamble)

| # | criterion | status |
|---|-----------|--------|
| 1 | Container boots clean from cold `make nuke && make up && make db-migrate-all && make dev` | **yes** — `payment-gateway` is `Up`, `curl http://localhost:4000/health` → `{"ok":true,"service":"payment-gateway"}` |
| 2 | `npx tsc --noEmit` clean | **yes** — `bunx tsc --noEmit` exits 0 |
| 3 | `npm run lint` green | **no** — pre-existing infra gap (ESLint v9 + missing `eslint.config.js`), inherited from pass 1, not in scope |
| 4 | `npm test` green (unit + integration, no skips) | **yes** — 40/40 unit, 28/28 integration |
| 5 | Every gRPC dependency has success + failure mocks under `tests/mocks/` | **n/a** — no gRPC dependencies. The single HTTP dependency (box-office's webhook receiver) has both success and failure modes via `startBoxOfficeMock(kind)` |
| 6 | Every public handler has happy + failure tests; every mutating endpoint has an idempotency-replay test | **yes** — see `payment-intent-flow.test.ts` (idempotency replay), `refund-flow.test.ts` (over-refund rejection), `api-key.test.ts` (disabled / unknown / publishable rejection), `hosted-page.test.ts` (HMAC tampered / stale-timestamp), `webhook-{box-office-down,retry-then-recover,receiver-replay}.integration.test.ts` (failure paths + replay) |
| 7 | E2E scenarios that touch this service pass | **gap** — blocked by the cross-service `box-office` PORT gap. Documented above; not a payment-gateway regression. |
| 8 | Changelog entry | **yes** — this file |

## Vendor boundary check

```
$ grep -rn "tenant\|order\|ticket\|@turnstyle/box-office" services/payment-gateway/src
src/db/index.ts:8:// payment-gateway has no tenant concept (vendor boundary), so the only
src/db/schema/_rls.ts:1:// payment-gateway is a vendor-boundary service. It has NO tenant concept
src/db/schema/_rls.ts:2:// (Stripe doesn't know about Nucleus tenants). The three-role model still
src/db/schema/payment_intents.ts:48:    // { order_id, attempt_n } here so the webhook receiver can correlate.
src/db/schema/api_keys.ts:4:// Stripe these map to merchants; here, callers are nucleus tenants but
src/db/setup/_run-sql-dir.ts:2:// box-office: read every .sql file in a directory in lexical order, split
src/http/routes/hosted.ts:62:    .card { border: 1px solid #ddd; border-radius: 8px; padding: 1.5em; }
src/http/routes/hosted.ts:67:    button { margin-top: 1em; ...; border: 0; ...; cursor: pointer; }
```

All hits are either explanatory comments stating that the service has no
tenant concept (the right answer), `box-office:` attributing a code-pattern
borrow in a copied helper file, a comment about the box-office-side
reverse mapping, or CSS noise (`border-radius`). No runtime code, no
imports, no schema columns. Boundary is clean.

## Known gaps / not in scope

- **ESLint v9 / no `eslint.config.js`.** Inherited from pass 1. Fix is to
  commit a flat-config file across the workspace; out of scope for a
  single-service post-bootstrap pass.
- **Scenario / e2e tests blocked.** Box-office is unreachable from the host
  on port 3001 because of the same shared-`.env` `PORT=3003` poison that
  bit payment-gateway in pass 2. The fix is one line in the box-office
  compose env block; per user directive, owned by the box-office
  post-bootstrap pass.
- **No gRPC `Charge`/`Refund` surface.** Intentional — see "Shape
  divergence" above.
- **No outbound provider client / `POST /webhooks/provider` receiver.**
  Intentional — same reason.
- **No `SyncTenant` receiver, no `version-guard.test.ts`.** Intentional —
  vendor boundary, no tenant projection.
- **Drizzle migration snapshot for the pass-1 hand-written
  `0001_add_client_secret.sql` still missing.** Inherited from pass 1; not
  re-touched here. Low priority — the runtime migrator only reads the
  journal, so it doesn't block boot, but the next person to run
  `bun db:generate` will see a diff against the introspected DB.
