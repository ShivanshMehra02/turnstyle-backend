# Shared preamble — post-bootstrap pass — READ FIRST

Every per-service prompt in this directory inherits these rules. The
init pass (`docs/prompts/init/`) created the schema, migrations,
Dockerfiles and stub handlers. The bootstrap pass (prompt 08) wired
the root `docker-compose.yml`, `Makefile`, init scripts, e2e suite,
and `.env.example`. **The infra now boots. Most services do not.**
Your job in this pass is to make your service actually run, actually
pass its own tests, and actually pass the e2e scenarios that touch it.

## Read these before writing any code

In order:

1. `docs/prompts/init/00-shared-preamble.md` — original rules. **Still
   binding** (RLS, idempotency, commit-first rollback, version-guarded
   receivers, one writer per aggregate, no DB-to-DB across services,
   `.proto` files are sacred).
2. `docs/prompts/init/0X-<your-service>.md` — the service-specific
   contract from the init pass. Your handlers must still satisfy it.
3. `docs/context/changelog/2026-04-08-bootstrap.md` — what bootstrap
   changed under your feet (env vars, runtime roles, Dockerfile
   shape, init scripts).
4. Your service's `README.md` and existing source.

## What bootstrap left for you

The compose stack is real. `make up` brings postgres+redis healthy,
init scripts create 7 DBs + the 6 platform `auth.*` schemas, and
`make db-migrate-all` runs every service's migrations as
`nucleus_owner` (or `auth_gateway_owner`). Per-container env
overrides in `docker-compose.yml` set the **runtime** role
(`nucleus_services` / `auth_gateway_app`) so the running server is
RLS-bound. **Do not "fix" this by switching the running container
back to `nucleus_owner`** — that's the round-1 candidate trap.

Status as of handoff (see bootstrap changelog for detail):

| service          | migrates | container boots | unit tests |
|------------------|----------|-----------------|------------|
| auth-gateway     | yes      | **no** (JWT key + grants) | partial |
| identity-core    | yes      | **no** (TS build broken)  | red |
| box-office       | yes      | yes             | 2 fail |
| support-core     | yes      | yes             | 21 fail |
| fulfillment-core | yes      | **no** (TS build broken)  | jest missing |
| payment-gateway  | yes      | yes             | 19 fail |
| scanner-ingest   | **no** (alembic env.py) | **no** (proto stubs) | n/a |

If your row says "no" anywhere, that is your first bug. Fix the boot
before you write a single new test.

## Non-negotiable rules (carried forward)

All seven rules from `docs/prompts/init/00-shared-preamble.md` still
apply verbatim. The ones most likely to bite you in this pass:

1. **RLS is not optional.** The container now runs as
   `nucleus_services`. Every query must `SET LOCAL app.tenant_id` /
   `SET LOCAL app.user_id` inside its transaction. If a test
   "passes" without that, the test is running as `nucleus_owner`
   and is lying to you. Fix the test, not the query.
2. **Idempotency.** Every mutating gRPC method takes
   `{op}:{order_id}:{attempt_n}` and returns `was_already_*`.
   Replay returns the stored response verbatim, in the same
   transaction as the original write.
3. **Commit-first rollback.** Local row commits before the remote
   call. On remote failure, mark `*_status='failed'` and let the
   reconciler retry. Never roll back a committed local row.
4. **Version-guarded receivers.** `Sync*` ignores
   `incoming.version <= local.version` and returns no-op success.
5. **`.proto` files are sacred.** No field renumbering, no
   removals. Add fields at the end with new numbers.

## The mock-counterparty testing pattern — REQUIRED

This pass introduces a uniform pattern for testing cross-service
calls without booting the entire stack. Every service must ship
**mock counterparties** for every service it depends on, and use
those mocks in its own integration tests. The e2e suite is the only
place where the real stack is exercised.

### What a mock counterparty is

For every external service your code calls, ship two implementations:

- **success mock** — returns canned-but-realistic happy-path
  responses. Used by the default integration suite.
- **failure mock** — returns the error shape your service is
  supposed to handle (UNAVAILABLE, ALREADY_EXISTS, idempotency
  conflict, etc.). Used by the failure-path tests.

Both implement the **same wire surface** as the real counterparty:

- **gRPC counterparty:** implement the real `.proto` service in a
  small in-process server (use `@grpc/grpc-js` `Server` for TS,
  `grpc.aio.server` for Python). Bind to `127.0.0.1:0` so each test
  gets a free port. The test points its real client at that port.
  Do **not** mock the client class — mock at the wire so the
  serialization, idempotency-key handling, and error-code mapping
  are all under test.
- **HTTP counterparty:** for services with a REST surface
  (auth-gateway public API, payment-gateway provider webhooks),
  spin up a tiny `fastify` / `express` / `aiohttp` app in-process
  with handlers that match the real route shape. Same rule: bind
  to `:0`, point the real HTTP client at it.

### Where mocks live

```
services/<your-service>/tests/mocks/
  fulfillment-core.success.ts     # implements the .proto, returns happy
  fulfillment-core.failure.ts     # implements the .proto, returns errors
  payment-gateway.http.success.ts # express app with happy webhooks
  payment-gateway.http.failure.ts # express app with provider 5xx
  index.ts                        # exports startMock(...) helpers
```

A `startMock(kind: 'success'|'failure')` helper returns
`{ port, stop }` so each test can spin one up in `beforeEach` and
tear it down in `afterEach`. Keep the mock files small — they are
not implementations, they are wire-level fixtures.

### How tests use mocks

```ts
// box-office saga test, fulfillment-core mocked
const fc = await startFulfillmentMock('success');
process.env.FULFILLMENT_CORE_GRPC_URL = `localhost:${fc.port}`;
// ...exercise the saga, assert orders.state, assert idempotency...
await fc.stop();
```

The same test, swapped to the failure mock, must drive the saga into
the compensator branch and assert that holds are released and the
order ends up `failed` (not deadlocked, not committed).

### What this pattern is NOT

- It is **not a substitute for the e2e suite.** The e2e suite at
  `tests/e2e/` boots the real stack and exercises the seams for
  real. Both must pass.
- It is **not a substitute for unit tests.** Unit tests still cover
  pure logic (idempotency-key parsing, password hashing, version
  guards) without any network at all.
- It is **not "mock at the client class" mocking.** If you find
  yourself writing `vi.mock('../grpc/clients/fulfillment')`, stop.
  The whole point is to exercise the real client against a real
  server that happens to be canned.

### Counterparty matrix

| service | depends on (gRPC)        | depends on (HTTP)        |
|---------|--------------------------|--------------------------|
| auth-gateway     | —                          | (it IS the HTTP surface) |
| identity-core    | support-core, box-office, fulfillment-core, scanner-ingest (sync push) | auth-gateway (`/_internal/admin`) |
| support-core     | —                          | —                        |
| box-office       | identity-core, fulfillment-core, payment-gateway | payment-gateway provider webhooks |
| fulfillment-core | identity-core (sync recv)  | —                        |
| payment-gateway  | box-office (settlement callback) | provider HTTP (outbound) |
| scanner-ingest   | fulfillment-core (Redeem)  | —                        |

Every cell in that table is a mock counterparty file you must ship.
List them in your changelog.

## What "done" means for this pass

1. **Container boots clean** — `make dev` shows your service `Up`,
   not `Restarting`, after a cold `make nuke && make up &&
   make db-migrate-all && make dev`.
2. **`npx tsc --noEmit` / `mypy` is green** in your service.
3. **`npm run lint` / `ruff check` is green.**
4. **`npm test` / `pytest` is green** — all unit + integration
   tests pass, no skips except for the cross-service gaps you
   explicitly document in your changelog.
5. **Every gRPC dependency has a success-mock and a failure-mock**
   under `tests/mocks/` and at least one integration test uses
   each.
6. **Every public handler has at least one happy + one failure
   path test, and every mutating RPC has an idempotency-replay
   test.**
7. **The e2e scenarios that touch your service pass** when run via
   `make test-e2e` from a cold stack. The list of which scenarios
   touch which service is in each per-service prompt below.
8. **Changelog entry** at
   `docs/context/changelog/YYYY-MM-DD-<service>-postbootstrap.md`
   listing every file touched, the test outputs, the mocks shipped,
   and any known gaps.

If ANY of 1–8 is not true, the work is not done. Do not report
"complete" until they all are.

## Ground rules

- You own your service directory end-to-end. You do **not** edit
  other services' source. If another service is the blocker, file
  it as a known gap and use a mock counterparty.
- You **may** edit shared infra: `docs/context/*.md`,
  `docker-compose.yml`, `infra/postgres/init/*`, `.env.example`,
  `Makefile`, `tests/e2e/helpers/*`. Do so conservatively and call
  it out in your changelog.
- You **may not** edit another service's migrations, models,
  handlers, mocks, or tests.
- If the bootstrap pipeline is broken in a way that blocks you,
  fix it (it's shared infra) and document the fix.
- Every `.proto` file is sacred.
