# Agent prompt — scanner-ingest (post-bootstrap pass)

**Read `docs/prompts/post-bootstrap/00-shared-preamble.md` first.**

You own `services/scanner-ingest/` end-to-end. scanner-ingest is
the Python service in the fleet (FastAPI + SQLAlchemy 2.x +
Alembic). It receives QR scans from physical scanners at venue
gates, calls fulfillment-core's `Redeem`, and records the scan
locally for audit + replay. The init pass left you with an
Alembic project and stub handlers. Bootstrap **could not** run
your migrations and your container does not boot.

## Failures inherited from bootstrap (fix these first)

This service is the worst off in the fleet — bootstrap left two
hard blockers and zero tables.

1. **Alembic `MissingGreenlet` error on `alembic upgrade head`.**
   `alembic/env.py` constructs an `async` SQLAlchemy engine but
   Alembic itself runs synchronously, so the migration context
   blows up. Fix `env.py` to use the
   `connection.run_sync(...)` pattern from the SQLAlchemy 2.x
   async cookbook, OR add a sync engine path that's used only
   inside `run_migrations_online`. The async engine can stay
   for the application; only the migration runner needs to be
   sync-compatible.

   After the fix, `make db-migrate-all` must run scanner-ingest's
   alembic step cleanly and `psql -d scanner_ingest -c '\dt'`
   must show real tables.

2. **`ImportError: cannot import name 'common_pb2' from
   'app.grpc.generated'` on container start.** The proto stub
   generation step is missing or broken. Either:
   - Add a `make proto` target (or a `prebuild` script) that
     runs `python -m grpc_tools.protoc ...` against
     `proto/common/common.proto` and the fulfillment-core proto,
     and bake the generated files into the Docker image, OR
   - Commit the generated `*_pb2.py` / `*_pb2_grpc.py` files
     into `app/grpc/generated/` (the Python convention is to
     check them in).

   Either path is fine — pick one, document it in the README,
   and make sure `docker compose build scanner-ingest` produces
   a working image from a clean checkout.

3. **`DATABASE_URL` env override** is in `docker-compose.yml`
   using the `postgresql+asyncpg://` driver for the runtime app
   (asyncpg is the SQLAlchemy async driver). Migrations need a
   sync URL — handle that translation inside `env.py` (strip
   the `+asyncpg` for the sync engine).

Once 1+2 are fixed, `docker compose up -d scanner-ingest` must
show `Up` within 30s and `curl http://localhost:3005/health` must
return 200.

## Build out (carry-over from init pass)

Full handler list in `docs/prompts/init/07-scanner-ingest.md`.
Stubs to finish:

- `POST /scans` (HTTP, called by physical scanner devices) —
  takes `{ticket_qr, scanner_id}`. Inserts a `scans` row in
  `pending`, calls fulfillment-core `Redeem` over gRPC, on
  success records the result and returns `{status: redeemed |
  already_redeemed | invalid}`.
- `Redeem` mapping — pass through the `was_already_redeemed`
  flag from fulfillment-core to the device, and surface the
  double-scan-by-different-scanner case as a distinct response
  the device can flag for support.
- `SyncTenant` / `SyncEvent` receivers from identity-core /
  box-office — version-guarded. Maintain local projections so
  scanners can validate `tenant_id` / `event_id` offline-ish.
- `GET /scans` — staff dashboard endpoint, paginated.

## Mock counterparties this service must SHIP

scanner-ingest depends on **fulfillment-core (gRPC `Redeem`)**.
Ship under `services/scanner-ingest/tests/mocks/` (Python):

- `fulfillment_core_success.py` — `grpc.aio.server` implementing
  the real `fulfillment.proto`'s `Redeem`. Idempotent. Returns
  realistic responses (ticket_id, redeemed_at, was_already_*).
- `fulfillment_core_failure.py` — same proto, returns
  `UNAVAILABLE` or per-method overrides.
- `identity_core_sync_success.py` — implements identity-core's
  `SyncTenant` push receiver shape ONLY insofar as scanner needs
  to simulate identity pushing tenants in.
- `box_office_sync_success.py` — same for box-office's `SyncEvent`.

`start_mock(kind)` returns a `(port, stop_callable)` tuple.
Bind to `127.0.0.1:0`. The real `FulfillmentClient` gets
constructed against `localhost:{port}` — do NOT mock the client
class.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `test_idempotency_key.py`
- `test_version_guard.py`
- `test_scan_state_machine.py` — `pending → redeemed |
  already_redeemed | invalid`. Illegal transitions raise.
- `test_grpc_client.py` — pure unit, no network: error mapping
  from gRPC status codes to local enums.

### Integration tests (`tests/integration/`)
Real Postgres via compose. `nucleus_services`. RLS on. Use the
`pytest-asyncio` event loop for async tests, `pytest-postgresql`
or fixture-based truncation between tests.

- `test_scan_happy.py` — fulfillment success mock. POST /scans →
  `redeemed`. Replay → `already_redeemed` from local cache (no
  second gRPC call observed).
- `test_scan_double_by_same_device.py` — same scanner, same
  ticket, twice. Second returns `already_redeemed` from the
  local row.
- `test_scan_double_by_different_device.py` — second scanner.
  Second response includes the support-flag.
- `test_scan_invalid_ticket.py` — fulfillment failure mock
  returns `NOT_FOUND`. Scan row stored as `invalid`.
- `test_scan_fulfillment_unavailable.py` — fulfillment mock
  returns `UNAVAILABLE`. Scan row stored as `pending`,
  background reconciler retries on next tick.
- `test_sync_tenant_version_guard.py`
- `test_sync_event_version_guard.py`
- `test_rls_isolation.py` — two tenants, scans visible only to
  the right tenant.

### E2E scenarios (touched by this service)

- `redemption.test.ts`
- `double-scan.test.ts`
- `tenant-bootstrap.test.ts` (sync receiver)

## Done when

All eight post-bootstrap criteria green. Alembic migrates cleanly,
proto stubs build, container `Up` from cold `make nuke`,
`pytest -q` green, all four mock files shipped, e2e scenarios
above pass, changelog at
`docs/context/changelog/YYYY-MM-DD-scanner-ingest-postbootstrap.md`.
