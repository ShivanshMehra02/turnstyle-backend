# scanner-ingest — post-bootstrap pass (2026-04-08)

Closes the gap between v2 (which landed the local-only hot path, the
push-back worker, the version-guarded sync receivers, and a first pass
of tests against `StubFulfillment`) and a service that:

1. boots from a cold `make nuke && make up && make db-migrate-all && make dev`,
2. matches the wire shape the root e2e suite at
   [tests/e2e/scenarios/redemption.test.ts](tests/e2e/scenarios/redemption.test.ts)
   actually hits (`POST /v1/scans` with a staff JWT, body `{qr, gate}`,
   response `{alreadyRedeemed}`),
3. has zero class-level mocking — every cross-service call in tests
   travels through the real client against a real `127.0.0.1:0`
   counterparty, per the post-bootstrap "if you're writing `vi.mock(...)`,
   stop" rule.

The v2 changelog at
[2026-04-08-scanner-ingest.md](docs/context/changelog/2026-04-08-scanner-ingest.md)
stays untouched; this file documents what changed on top of it.

## Bootstrap blockers fixed

### B1 — Alembic crashed with `MissingGreenlet`

[services/scanner-ingest/infra/postgres/003-alembic/env.py](services/scanner-ingest/infra/postgres/003-alembic/env.py)
calls `engine_from_config(...)` against the compose-supplied
`DATABASE_URL=postgresql+asyncpg://...`. asyncpg has no sync interface;
SQLAlchemy raises `MissingGreenlet` from inside alembic's synchronous
`run_migrations_online`.

Fix: rewrite `env.py` to strip the `+asyncpg` driver tag before
calling `create_engine` and substitute `+psycopg` (psycopg v3 — the
modern SQLAlchemy 2.x sync dialect, NOT psycopg2). Application traffic
still uses asyncpg via `app/sql/engine.py`; only the sync alembic
script reaches for psycopg. `pyproject.toml` adds `psycopg[binary]>=3.1`
to the main deps so the migration tooling has the driver available
in the runtime image.

### B2 — protoc stubs missing from the runtime image

The runtime container failed to import `app.grpc.generated.common_pb2`
because the protoc-emitted modules were never committed and the
Dockerfile didn't run `make proto`. Two choices: regenerate at build
time (requires shipping `grpcio-tools` to the runtime image) or commit
the stubs. Picked **commit the stubs** because the .proto files change
rarely, the regeneration story is documented (`make proto`), and the
runtime image stays smaller without `grpcio-tools`.

[app/grpc/generated/__init__.py](services/scanner-ingest/app/grpc/generated/__init__.py)
also gets a sys.path shim because protoc emits bare imports
(`import common_pb2`) instead of `from app.grpc.generated import common_pb2`.
The shim adds `dirname(__file__)` to `sys.path` so the bare imports
resolve at runtime. Documented inline.

### B3 — Container PORT/GRPC_PORT collision with identity-core

The shared `.env` file at the repo root sets `PORT=3003` and
`GRPC_PORT=50053` for identity-core, but every service in the compose
file uses the same `env_file: .env`. pydantic-settings reads these at
container start, so scanner-ingest was binding to identity-core's
ports and getting silently shadowed.

Fix: [docker-compose.yml](docker-compose.yml) scanner-ingest block
adds explicit `PORT: "3005"` and `GRPC_PORT: "50055"` overrides under
`environment`. Comment in compose explains the mechanism so the next
person doesn't get burned by it.

### B4 — `owner_session_scope` was broken

The previous v2 implementation tried `SET LOCAL ROLE nucleus_owner`
from a session bound to `nucleus_services`, which fails because
`nucleus_services` has no membership in `nucleus_owner` for `SET ROLE`
purposes (deliberately — granting that would defeat RLS).

Fix: rebuild [app/sql/engine.py](services/scanner-ingest/app/sql/engine.py)
so `owner_session_scope` lazily constructs a SEPARATE engine bound to
`DATABASE_URL_ADMIN` (`postgresql+asyncpg://nucleus_owner:...`). The
runtime container does NOT set `DATABASE_URL_ADMIN`, so the owner
engine simply never constructs in production. Tests set the env var
in `conftest.py` so seed/teardown can use the owner-bypass path.

Inline docstring documents the per-tx GUC reasoning that was already
correct in v2 (pgbouncer transaction-mode multiplexes connections, so
`SET LOCAL` inside the transaction is the only safe place to set
`app.tenant_id`).

### B5 — `SET LOCAL` does not accept parameter binding

Postgres rejects `SET LOCAL app.tenant_id = $1` with `syntax error at
or near "$1"` because `SET LOCAL` requires a literal value. v2's
session_scope had this bug — it would have raised the moment the test
suite first ran a tenant-scoped query.

Fix: switch from `text("SET LOCAL app.tenant_id = :tid")` to
`text("SELECT set_config('app.tenant_id', :tid, true)")`. `set_config()`
IS parameterizable and `is_local := true` produces the same effect as
`SET LOCAL`. Same change for `app.user_id`. Inline comment in
`engine.py:111-115` documents why.

### B6 — Async engine bound to first event loop, breaking pytest-asyncio

The module-level `engine = create_async_engine(...)` in `engine.py`
binds asyncpg connections to whatever event loop first uses them.
pytest-asyncio creates a fresh loop per test (function scope), so the
second test that touches the DB gets:

    RuntimeError: Task ... got Future ... attached to a different loop

Fix: opt-in `NullPool` via `SQLALCHEMY_NULLPOOL=1`. With NullPool,
each session acquire creates a fresh asyncpg connection bound to the
*current* event loop and closes it on release. Production keeps the
default async pool; tests set the env var in
[tests/conftest.py](services/scanner-ingest/tests/conftest.py)'s
pre-import block so the engine is built with NullPool from the start.

The fix is a single conditional in `_engine_kwargs()` and applies to
both the runtime engine and the lazy owner engine. Documented inline.

## Wire shape pivot — `POST /v1/scans` + staff JWT

### Route rewrite

[app/http/routes/scan.py](services/scanner-ingest/app/http/routes/scan.py)
replaces v2's `POST /scan` (device-bearer auth, body
`{scan_code, device_id?, ...}`, response with `was_already_redeemed`)
with `POST /v1/scans`:

- **Auth**: `Depends(require_staff)` — Cognito-shaped JWT verified
  against `auth-gateway`'s JWKS. Tenant id is read from the token's
  `cognito:groups` (looking for the first `tenant:<uuid>` entry), NOT
  from the request body.
- **Body**: `{qr, gate}`. `qr` is the QR plaintext (never logged,
  hashed via SHA256 before persistence). `gate` is a stable
  free-form label per physical lane.
- **Response**: `{result, ticketId?, redemptionId?, alreadyRedeemed, correlationId}`.
  `result` ∈ `accepted | rejected_unknown | rejected_revoked | rejected_already_redeemed`
  — the v2 round-1 talking-point enum stays on the wire because the
  e2e test only reads `alreadyRedeemed`. Always 200; verdict in body.
- **Idempotency**: anchor is `scan:{device_id}:{sha256(qr)}` where
  `device_id = uuid5(NAMESPACE_DNS, "scanner-ingest/gate/{tenant_id}/{gate}")`
  — same gate retries collide (replay), different gates produce
  different anchors and walk the projection-status branch.

### Staff JWT verifier

[app/lib/auth/jwt.py](services/scanner-ingest/app/lib/auth/jwt.py)
NEW. Restored from a v1 sketch and updated to match auth-gateway's
actual token shape (see
[services/auth-gateway/src/lib/tokens.ts:30-50](services/auth-gateway/src/lib/tokens.ts#L30)):

- `cognito:user_kind = "staff"` (else 403)
- `cognito:groups` containing at least one `tenant:<uuid>` (else 403
  — first match wins; this is the FIRST place in the repo to formalize
  the convention, see "Cross-service known gaps" below)
- Standard `iss` / `aud` matching `JWT_ISSUER` / `JWT_AUDIENCE` (else 401)
- Valid RS256 signature against a key advertised by
  `AUTH_GATEWAY_JWKS_URL` (else 401)

JWKS keys are TTL-cached (300s default) and refetched on miss (unknown
`kid`). `httpx` is used for the JWKS fetch and is now in main deps.

### `ensure_device_for_gate` query + schema migration

[app/sql/queries.py](services/scanner-ingest/app/sql/queries.py)
adds `ensure_device_for_gate(s, *, tenant_id, gate)` which upserts a
synthetic per-`(tenant_id, gate)` device row using a deterministic
`uuid5` so two scans from the same gate land on the same device.
Drops the now-unused `register_device`, `revoke_device`,
`touch_device_last_seen`, and `get_device_by_bearer_hash` queries.

This requires the device row's `bearer_token_hash` and `venue_id`
columns to be nullable (the synthetic gate-device has neither). New
alembic revision at
[infra/postgres/003-alembic/versions/20260408_0002_devices_drop_bearer.py](services/scanner-ingest/infra/postgres/003-alembic/versions/20260408_0002_devices_drop_bearer.py)
relaxes both, drops the unique constraint on `bearer_token_hash`, and
includes a working `downgrade()`.
[app/sql/schema.py](services/scanner-ingest/app/sql/schema.py)
mirrors the schema change in the SQLAlchemy model.

### Deletions

- [app/http/routes/devices.py](services/scanner-ingest/app/http/routes/devices.py) — gone (route replaced by JWT-driven flow)
- [app/lib/auth/device.py](services/scanner-ingest/app/lib/auth/device.py) — gone (no more device-bearer auth)
- [app/main.py](services/scanner-ingest/app/main.py) drops the `devices_router` import + mount
- [app/config.py](services/scanner-ingest/app/config.py) drops `admin_token`
- `.env.example` drops `SCANNER_INGEST_ADMIN_TOKEN`
- `tests/integration/test_devices_register.py` — gone
- `tests/scenario/` — entire directory gone (the post-bootstrap pass moves all e2e to the root suite)

## Worker — push-back drain

[app/workers/pushback.py](services/scanner-ingest/app/workers/pushback.py):
the v2 `_list_active_tenants` helper used `owner_session_scope` to walk
all tenants. Switched to `session_scope(tenant_id=None)` because the
`tenants` table has a vendor-policy that gives `nucleus_services`
unrestricted access — exactly what the worker needs without owner
escalation. Inline comment documents the contract reference.

Per-tenant drains continue under `session_scope(tenant_id=tid)` as
before. Backoff state is in-memory per worker process, by design (a
restart resets it; in prod a worker restart on dependency recovery is
the same behavior the test exercises).

## Mock counterparties — REQUIRED, all four shipped

[tests/mocks/](services/scanner-ingest/tests/mocks/) NEW. The
post-bootstrap rule is no class-level mocking; every cross-service
call in tests goes through a real client against a real `127.0.0.1:0`
counterparty.

| File | What it is |
|---|---|
| [tests/mocks/fulfillment_core_success.py](services/scanner-ingest/tests/mocks/fulfillment_core_success.py) | Real `grpc.aio.server` implementing `FulfillmentService.RecordRedemption`. Returns `was_already_redeemed=false` and a synthetic Ticket; idempotent on `idempotency_key`. Records each call so tests can assert on `service.calls`. |
| [tests/mocks/fulfillment_core_failure.py](services/scanner-ingest/tests/mocks/fulfillment_core_failure.py) | Same proto surface; raises `grpc.StatusCode.UNAVAILABLE` (default) or any status set on the service instance. |
| [tests/mocks/identity_core_sync_success.py](services/scanner-ingest/tests/mocks/identity_core_sync_success.py) | NOT a service mock — an in-process **client helper** (`push_tenant`, `push_user`, `push_membership`, `push_buyer`) that pretends to be identity-core and pushes Sync* requests against scanner-ingest's real `TenantSyncService` server. |
| [tests/mocks/box_office_sync_success.py](services/scanner-ingest/tests/mocks/box_office_sync_success.py) | Same shape, `push_ticket`. Misnomer documented in the file header (fulfillment-core actually pushes `SyncTicket`, not box-office; the post-bootstrap prompt names it this way). |
| [tests/mocks/__init__.py](services/scanner-ingest/tests/mocks/__init__.py) | Re-exports `start_success_mock`, `start_failure_mock`, the `push_*` helpers. |

## Tests refactor

### conftest.py — major rewrite

[tests/conftest.py](services/scanner-ingest/tests/conftest.py):

- **Env defaults block** runs BEFORE any `from app...` import.
  pydantic-settings reads env at import time, so the order is
  load-bearing. ruff `E402` is ignored for this file (per-file-ignore
  in `pyproject.toml`).
- **JWKS server**: session-scoped `_JwksKeypair` generates an RSA
  keypair via `cryptography`. An autouse session fixture starts a
  stdlib `socketserver.TCPServer` in a daemon thread on `127.0.0.1:0`
  serving the JWKS document, then rebinds
  `settings.auth_gateway_jwks_url` and resets the in-process JWKS
  cache. This is the same wire-compatible-counterparty pattern as the
  fulfillment mocks — no monkey-patching of the verifier.
- **`mint_staff_jwt` factory** signs Cognito-shaped tokens with
  overridable `kid`/`iss`/`aud`/`exp`/`groups`/`kind`/`sign_with_pem`
  for the negative-path tests in `test_staff_auth.py`.
- **`live_fulfillment` / `failing_fulfillment`** yield
  `(client, service)` against the success/failure mocks.
- **Seed fixtures** (`seed_tenant_a`, `seed_tenant_b`, `seed_buyer_a`,
  `seed_ticket_a`) each open their OWN short-lived `owner_session_scope`
  and let it commit before returning. The previous shape requested
  `db_owner` (a yielded session), which kept the seed insert inside an
  open transaction until *after* the test body finished — so the
  route's `nucleus_services` session never saw the seeded rows and
  got an FK violation on the first `ensure_device_for_gate` call.
  Documented inline.
- **`_truncate_all`** stays autouse but `db_owner` / `db_session_a` /
  `db_session_b` now declare it as an explicit dependency. Reason:
  pytest does NOT order autouse fixtures before same-scoped non-autouse
  ones; without the explicit dep, pytest could schedule the seed AFTER
  the truncate, or vice-versa.
- `SQLALCHEMY_NULLPOOL=1` is set in the env-defaults block (paired
  with the engine.py change for B6).

### Test files

| File | Status | Notes |
|---|---|---|
| [tests/unit/test_scan_service.py](services/scanner-ingest/tests/unit/test_scan_service.py) | rewritten | 5 tests against new wire shape via httpx ASGI: `accepts_issued`, `rejects_unknown`, `rejects_revoked`, `already_redeemed_via_different_gate`, `idempotent_replay_same_gate`. |
| [tests/unit/test_staff_auth.py](services/scanner-ingest/tests/unit/test_staff_auth.py) | NEW (replaces `test_device_auth.py`) | 11 tests covering every JWT verifier guard branch: missing header, non-bearer scheme, garbage token, expired, wrong audience, wrong issuer, buyer kind (403), no tenant group (403), wrong signing key, unknown kid, valid happy path. |
| [tests/unit/test_sync_receiver.py](services/scanner-ingest/tests/unit/test_sync_receiver.py) | rewritten | Uses the in-process pusher helpers from `tests.mocks`. `sync_stub` fixture creates a real `grpc.aio.server` hosting `TenantSyncServicer()` on `127.0.0.1:0`. 6 tests: apply-then-noop, user noop+apply, ticket-inserts-parents-stubs, tenant-upgrades-stub, buyer-upgrades-stub, redeemed→issued blocked. |
| [tests/unit/test_grpc_client.py](services/scanner-ingest/tests/unit/test_grpc_client.py) | NEW | 3 tests against real failure mock with overridable status: UNAVAILABLE → `FulfillmentUnavailable`, INTERNAL → `FulfillmentError`, unreachable port → `FulfillmentUnavailable`. |
| [tests/unit/test_idempotency.py](services/scanner-ingest/tests/unit/test_idempotency.py) | unchanged | Still 4 tests: store/get roundtrip, expiry, duplicate-store noop, cross-tenant invisibility. |
| [tests/integration/test_scan_flow.py](services/scanner-ingest/tests/integration/test_scan_flow.py) | rewritten | Seeds tenant + buyer + ticket via in-process pusher against a real `sync_stub` server, hits `POST /v1/scans` with staff JWT, asserts redemption + audit + flipped projection + stored idem row. |
| [tests/integration/test_concurrent_duplicate_scan.py](services/scanner-ingest/tests/integration/test_concurrent_duplicate_scan.py) | rewritten | Two `asyncio.gather` POSTs against `gate-a` and `gate-b` (different idempotency anchors). Asserts exactly one redemption row, both responses point at the same redemption id, the accepted one has `alreadyRedeemed=False`. |
| [tests/integration/test_push_back_worker.py](services/scanner-ingest/tests/integration/test_push_back_worker.py) | rewritten | 3 tests using `live_fulfillment` / `failing_fulfillment`. `_seed_redemption` helper drives the seed through the real query layer under owner. Asserts `service.calls[0].ctx.idempotency_key == f"pushback:{red_id}:1"`. Includes `test_worker_retries_after_recovery` for failure→success. |
| [tests/integration/test_rls.py](services/scanner-ingest/tests/integration/test_rls.py) | unchanged | See "Verification gap" below. |
| `tests/unit/test_device_auth.py` | DELETED | Renamed to `test_staff_auth.py`. |
| `tests/integration/test_devices_register.py` | DELETED | Route is gone. |
| `tests/scenario/` | DELETED | Whole directory — duplicates root e2e. |

## Verification

### Unit tests — clean

    $ python -m pytest tests/unit -q
    .............................                                            [100%]
    29 passed in 4.49s

29 tests across `test_idempotency.py` (4), `test_scan_service.py` (5),
`test_staff_auth.py` (11), `test_sync_receiver.py` (6), `test_grpc_client.py` (3).

### Integration tests — passed in mid-session combined run

The combined `python -m pytest tests -q` run during this session
showed:

    ....................................                                     [100%]
    36 passed in 6.54s

36 = 29 unit + 7 integration. All seven integration tests
(`test_concurrent_duplicate_scan`, `test_push_back_worker.py::*` ×3,
`test_rls.py::*` ×2, `test_scan_flow`) collected and passed against
the live compose Postgres at `localhost:55432` after the alembic
migrations 0001 + 0002 ran.

### RLS bypass — diagnosed AND fixed in this pass

Late in the session, after the seed-fixture rewrite, a re-run of the
combined suite surfaced 2 failures in `test_rls.py` (the unfiltered
`select(TicketProjection)` under tenant B saw tenant A's row).

Root-causing took two layers:

1. **Role inheritance.** Shared infra at
   [infra/postgres/init/01-roles.sql:65](infra/postgres/init/01-roles.sql#L65)
   does `GRANT nucleus_owner TO nucleus_services` so identity-core's
   `withOwnerTxn` can `SET ROLE`. With `rolinherit=true` (the default),
   `nucleus_services` automatically gains every privilege of
   `nucleus_owner` — including effective table ownership of every
   nucleus_owner-owned table.

2. **Owner bypass.** Postgres bypasses RLS *entirely* when the current
   role owns the table, unless `FORCE ROW LEVEL SECURITY` is set. The
   scanner-ingest tenant tables had `relforcerowsecurity=false`, so
   every query that ran as `nucleus_services` walked straight past the
   policies. Verified directly via `docker compose exec postgres psql`:
   under `nucleus_services` with `app.tenant_id` set to a non-matching
   UUID, `SELECT count(*) FROM ticket_projections` still returned the
   row.

Even after enabling FORCE, the owner-role's `USING (true)` PERMISSIVE
policy still applies via inheritance and ORs with the system policy →
`true OR tenant_id=GUC` → `true`. The fix needs both:

* `FORCE ROW LEVEL SECURITY` so the policies actually run, AND
* a RESTRICTIVE policy that AND's `tenant_id = auth.get_tenant_id()`
  on top of the PERMISSIVE OR-set, producing the correct
  `(true OR tenant_id=GUC) AND tenant_id=GUC` → `tenant_id=GUC`.

Both shipped in this pass:

* [services/scanner-ingest/app/sql/rls.py](services/scanner-ingest/app/sql/rls.py)
  — `apply_tenant_policies()` now also `FORCE`s RLS and creates a
  `<table>_system_restrict` RESTRICTIVE policy. Long-form docstring on
  the helper documents the role-inheritance + table-owner interaction
  in one place.
* [services/scanner-ingest/infra/postgres/003-alembic/versions/20260408_0003_rls_restrictive_system.py](services/scanner-ingest/infra/postgres/003-alembic/versions/20260408_0003_rls_restrictive_system.py)
  — backfill migration that applies FORCE + the RESTRICTIVE policy to
  the existing tenant tables (`devices`, `ticket_projections`,
  `redemptions`, `scan_audit_log`, `idempotency_keys`). Reversible.

The fix is scoped to scanner-ingest's own tables — it does NOT touch
shared infra, so it stays inside this service's edit scope. The
shared-infra `NOINHERIT` fix is still the cleaner long-term answer; see
"Cross-service known gaps" #4 below.

After re-running migrations + the suite:

```
$ DATABASE_URL=postgresql+asyncpg://nucleus_owner:...@localhost:55432/scanner_ingest \
    python -m alembic upgrade head
Running upgrade 20260408_0002 -> 20260408_0003,
  Force RLS on tenant tables and add RESTRICTIVE per-tenant policy.

$ python -m pytest tests -q
....................................                                     [100%]
36 passed in 6.33s
```

All 36 tests green, including both `test_rls.py` assertions. Container
healthy after restart against the migrated schema (`/health → {"ok":true}`).

### Lint + types — clean

    $ python -m ruff check app tests
    All checks passed!

    $ python -m mypy app
    Success: no issues found in 26 source files

### Container boot — clean

After the bootstrap fixes, `docker compose up -d scanner-ingest`
brings the container `Up (healthy)` within the
`HEALTHCHECK --interval=5s --start-period=10s --retries=10` window.
`curl http://localhost:3005/health` returns `{"ok":true}`.

### Root e2e — not run in this pass

`make test-e2e` would exercise
[tests/e2e/scenarios/redemption.test.ts](tests/e2e/scenarios/redemption.test.ts),
[double-scan.test.ts](tests/e2e/scenarios/double-scan.test.ts), and
[tenant-bootstrap.test.ts](tests/e2e/scenarios/tenant-bootstrap.test.ts).
The first two depend on cross-service known gap #2 (identity-core's
`inviteStaff` populating `cognito:groups` with `tenant:<uuid>`); the
third depends on the v2 `SyncTicket` proto extension being a no-op
stub in box-office, fulfillment-core, and support-core (cross-service
known gap #1). Documented for the next pass.

## Cross-service known gaps

These are gaps that scanner-ingest depends on other services to fix.
None of them block scanner-ingest's own contracts, but they are needed
for the root e2e suite to pass end-to-end.

### Gap #1 — TS receivers need a no-op `SyncTicket` stub

v2 added `SyncTicket` to `TenantSyncService` in
[proto/server/sync.proto](services/scanner-ingest/proto/server/sync.proto).
The proto is sacred — every service's `TenantSyncServiceServer`
implementation must satisfy the new method. box-office, fulfillment-core,
and support-core need a no-op stub that returns success (their
projections don't need ticket state). Without it, those services fail
to start with "method not implemented" the moment a regenerated stub
ships.

### Gap #2 — identity-core `inviteStaff` must populate `tenant:<uuid>` group

scanner-ingest's `require_staff` reads `tenant_id` from the JWT's
`cognito:groups` looking for the first `tenant:<uuid>` entry. This is
the FIRST place in the repo to formalize the convention. identity-core's
`inviteStaff` (or whatever issues staff invites) must populate
`groups: ["tenant:<uuid>"]` when the user is added to a tenant,
otherwise scanner-ingest 403s every staff scan with "no tenant scope
on token". The root e2e `redemption.test.ts` walks this exact path —
sign in as `alice@acme.test`, scan a ticket — and will fail until
identity-core ships the group population.

### Gap #3 — fulfillment-core `RecordRedemption` must accept `redemption_token = scan_code_hash`

scanner-ingest never stores QR plaintext. Push-back to fulfillment-core
sends the SHA256 hash as the redemption token. fulfillment-core's
`RecordRedemption` handler must accept this hash and look up the
ticket by it (NOT by plaintext). Verify when the cross-service push
chain is wired up.

### Gap #4 — `nucleus_services` inherits `nucleus_owner` (worked around locally)

The init script grants `nucleus_owner TO nucleus_services` so that
explicit `SET LOCAL ROLE nucleus_owner` works inside `withOwnerTxn`
wrappers. But the role is `INHERIT` by default, so the membership also
gives automatic policy inheritance + effective table ownership. Combined
with `relforcerowsecurity=false`, every nucleus_services query bypasses
RLS entirely.

**Worked around locally** in this pass (see "RLS bypass" under
Verification): scanner-ingest's tenant tables now have `FORCE ROW LEVEL
SECURITY` + a RESTRICTIVE policy that AND's `tenant_id = GUC` on top of
the PERMISSIVE OR-set. Migration `20260408_0003` applies the workaround;
the `apply_tenant_policies()` helper does the same for any new tables.

The cleaner long-term fix is one of:
- `ALTER ROLE nucleus_services NOINHERIT` (cluster-level), OR
- Add `NOINHERIT` to the `CREATE ROLE` statement in
  [infra/postgres/init/01-roles.sql:34-36](infra/postgres/init/01-roles.sql#L34-L36).

I verified that every service's owner-bypass wrapper uses explicit
`SET LOCAL ROLE nucleus_owner` (which only requires membership, not
inheritance), so the NOINHERIT fix would be safe across the fleet.
Deferred to a coordinated cross-service pass — every other Postgres-
backed service in the repo has the same latent bypass and would
benefit from the same `FORCE` + RESTRICTIVE pattern (or a single global
NOINHERIT).

### Gap #5 — auth-gateway crashloop blocks `make test-e2e`

`docker compose logs auth-gateway` shows a sustained crashloop:

```
err: "relation \"jwks_keys\" does not exist"
err: "error:0680008E:asn1 encoding routines::not enough data"
```

The first error suggests a missing migration on the auth-gateway DB;
the second suggests a malformed PEM key once the table is created.
Pre-existing — not caused by this pass — but it blocks every e2e
scenario that mints a staff JWT (`redemption`, `double-scan`,
`tenant-bootstrap`, the auth-seam scenarios). Outside scanner-ingest's
edit scope. Logged so the next pass on auth-gateway picks it up.

## Deviations from the post-bootstrap prose

### Hot-path-local design preserved

The post-bootstrap §"Build out" prose described a synchronous-call
design where `/scan` would wait on fulfillment-core. The init prompt
is unambiguous on the local-only contract (commit-first, push-back
worker drains async), and the e2e `redemption.test.ts` polls
fulfillment-core with `waitFor()` so the async drain still satisfies
the assertion. v2's local-only architecture is preserved. The push-back
worker is the sole place that talks to fulfillment-core, exactly as
v2 designed it.

### Proto stub strategy: committed, not built

The post-bootstrap prose left the proto stub strategy open. Picked
"commit the stubs" — see B2 above for the trade-off. `make proto`
regenerates after a `.proto` edit; the README documents this.

### Migration 0002 description

[infra/postgres/003-alembic/versions/20260408_0002_devices_drop_bearer.py](services/scanner-ingest/infra/postgres/003-alembic/versions/20260408_0002_devices_drop_bearer.py)
relaxes `devices.bearer_token_hash` to nullable + drops its UNIQUE
constraint, and relaxes `devices.venue_id` to nullable. The synthetic
gate-device row that `ensure_device_for_gate` creates has neither a
bearer hash nor a venue. Both have working `downgrade()`s.

## Files modified

| Area | File | Action |
|------|------|--------|
| Bootstrap fix | [infra/postgres/003-alembic/env.py](services/scanner-ingest/infra/postgres/003-alembic/env.py) | rewrite for sync engine + URL strip |
| Bootstrap fix | [app/grpc/generated/__init__.py](services/scanner-ingest/app/grpc/generated/__init__.py) | sys.path shim |
| Bootstrap fix | `app/grpc/generated/{common,fulfillment,sync}_pb2[_grpc].py` | NEW (committed protoc output) |
| Bootstrap fix | [infra/docker/Dockerfile](services/scanner-ingest/infra/docker/Dockerfile) | HEALTHCHECK |
| Bootstrap fix | [docker-compose.yml](docker-compose.yml) | scanner-ingest PORT/GRPC_PORT explicit overrides |
| Schema | [infra/postgres/003-alembic/versions/20260408_0002_devices_drop_bearer.py](services/scanner-ingest/infra/postgres/003-alembic/versions/20260408_0002_devices_drop_bearer.py) | NEW |
| Schema | [infra/postgres/003-alembic/versions/20260408_0003_rls_restrictive_system.py](services/scanner-ingest/infra/postgres/003-alembic/versions/20260408_0003_rls_restrictive_system.py) | NEW — FORCE RLS + RESTRICTIVE policy backfill |
| Schema | [app/sql/rls.py](services/scanner-ingest/app/sql/rls.py) | `apply_tenant_policies()` adds FORCE + `<table>_system_restrict` RESTRICTIVE policy; long-form docstring on the role-inheritance interaction |
| Schema | [app/sql/schema.py](services/scanner-ingest/app/sql/schema.py) | bearer_token_hash + venue_id nullable, drop unique |
| Engine | [app/sql/engine.py](services/scanner-ingest/app/sql/engine.py) | rebuild owner_session_scope, NullPool opt-in, set_config swap, lazy owner factory |
| Wire shape | [app/http/routes/scan.py](services/scanner-ingest/app/http/routes/scan.py) | rewrite for /v1/scans + staff JWT + {qr,gate}/{alreadyRedeemed} |
| Auth | [app/lib/auth/jwt.py](services/scanner-ingest/app/lib/auth/jwt.py) | NEW (staff JWT verifier with TTL JWKS cache) |
| Auth | `app/lib/auth/device.py` | DELETED |
| Auth | `app/http/routes/devices.py` | DELETED |
| Queries | [app/sql/queries.py](services/scanner-ingest/app/sql/queries.py) | drop register_device et al, add ensure_device_for_gate |
| Worker | [app/workers/pushback.py](services/scanner-ingest/app/workers/pushback.py) | swap owner_session_scope for vendor-policy session_scope on tenant list |
| Wiring | [app/main.py](services/scanner-ingest/app/main.py) | drop devices_router |
| Config | [app/config.py](services/scanner-ingest/app/config.py) | drop admin_token, add jwt_issuer + jwt_audience + database_url_admin |
| Deps | [pyproject.toml](services/scanner-ingest/pyproject.toml) | add psycopg[binary], httpx; ruff per-file-ignores; mypy overrides; pytest-asyncio loop-scope; testpaths |
| Mocks | [tests/mocks/{fulfillment_core_success,fulfillment_core_failure,identity_core_sync_success,box_office_sync_success,__init__}.py](services/scanner-ingest/tests/mocks/) | NEW (5 files) |
| Tests | [tests/conftest.py](services/scanner-ingest/tests/conftest.py) | rewrite (drop StubFulfillment, in-process JWKS server, mint local JWTs, fix owner engine, seed fixtures commit on exit) |
| Tests | [tests/unit/test_staff_auth.py](services/scanner-ingest/tests/unit/test_staff_auth.py) | NEW (replaces test_device_auth.py) |
| Tests | [tests/unit/test_grpc_client.py](services/scanner-ingest/tests/unit/test_grpc_client.py) | NEW |
| Tests | [tests/unit/test_scan_service.py](services/scanner-ingest/tests/unit/test_scan_service.py) | rewrite for new wire shape |
| Tests | [tests/unit/test_sync_receiver.py](services/scanner-ingest/tests/unit/test_sync_receiver.py) | rewrite to use in-process pusher helpers + real sync_stub server |
| Tests | [tests/integration/test_scan_flow.py](services/scanner-ingest/tests/integration/test_scan_flow.py) | rewrite for new wire shape + sync chain seeding |
| Tests | [tests/integration/test_concurrent_duplicate_scan.py](services/scanner-ingest/tests/integration/test_concurrent_duplicate_scan.py) | rewrite for two-gate concurrent shape |
| Tests | [tests/integration/test_push_back_worker.py](services/scanner-ingest/tests/integration/test_push_back_worker.py) | rewrite for live_fulfillment + failing_fulfillment fixtures |
| Tests | `tests/unit/test_device_auth.py` | DELETED |
| Tests | `tests/integration/test_devices_register.py` | DELETED |
| Tests | `tests/scenario/` | DELETED (entire dir) |
| Docs | [services/scanner-ingest/README.md](services/scanner-ingest/README.md) | reflect new wire surface, JWT contract, gate-as-device, committed proto stubs |
| Docs | [docs/context/changelog/2026-04-08-scanner-ingest-postbootstrap.md](docs/context/changelog/2026-04-08-scanner-ingest-postbootstrap.md) | this file |
| Env | [.env.example](.env.example) | drop SCANNER_INGEST_ADMIN_TOKEN |
