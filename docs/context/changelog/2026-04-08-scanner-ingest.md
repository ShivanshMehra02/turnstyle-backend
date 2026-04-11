# 2026-04-08 — scanner-ingest (v2 rebuild)

Rebuilt scanner-ingest against `docs/prompts/00-shared-preamble.md` + `docs/prompts/07-scanner-ingest.md`. The previous pass had the wrong contract (synchronous fulfillment-core call on the hot path, JWT auth, wrong wire shape, mocked-DB tests). This pass throws that out and rebuilds against the prompt.

## Headline changes

- **Hot path is local-only.** `POST /scan` reads its own ticket projection and writes a redemption row in a single transaction. No gRPC call to fulfillment-core on the request path.
- **Push-back worker** ([app/workers/pushback.py](../../../services/scanner-ingest/app/workers/pushback.py)) drains accepted redemptions to `fulfillment-core.RecordRedemption` asynchronously. Commit-first rollback: never undoes a committed local row.
- **Device bearer auth only.** `POST /scan` requires a device bearer issued by `POST /devices/register`. The JWT path has been deleted.
- **Per-transaction RLS GUCs.** `session_scope` issues `SET LOCAL ROLE nucleus_services` + `SET LOCAL app.tenant_id` inside the tx (not on connect — pgbouncer in transaction mode would lose connect-time state).
- **New gRPC `SyncTicket` RPC** on `TenantSyncService` (proto edit, see "Cross-service gap" below).

## Files touched

### `proto/`
- `proto/server/sync.proto` — added `SyncTicket` RPC + `TicketProjection`/`SyncTicketRequest`/`SyncTicketResponse` messages at the end. New field numbers; no edits to existing fields. Run `make proto` to regenerate Python stubs.

### `app/sql/`
- `engine.py` — rewrote `session_scope` (per-tx role+GUC); added `owner_session_scope()` for migrations + the worker's "list active tenants" query only.
- `queries.py` — full rewrite. New: `register_device`, `revoke_device`, `touch_device_last_seen`, `get_device_by_bearer_hash`, `ensure_tenant_stub`, `ensure_buyer_stub`, `find_ticket_for_scan`, `accept_redemption` (atomic ON CONFLICT insert + ticket flip, returns `(row, was_already_redeemed)`), `list_pending_pushback`, `mark_redemption_pushed`, `list_active_tenant_ids`, `log_scan_attempt`, idempotency helpers. `upsert_ticket_projection` has a defensive guard that refuses redeemed→issued even when version is greater (the round-1 trap).

### `app/lib/auth/`
- **deleted** `jwt.py`.
- `device.py` — `require_device` FastAPI dep (sha256 the bearer, look up `devices`, 401 on miss/revoked, stamp `last_seen_at`, populate `request.state`); `require_admin` (constant-time compare against `SCANNER_INGEST_ADMIN_TOKEN`).

### `app/http/routes/`
- `scan.py` — full rewrite. New wire shape (`ScanRequest`/`ScanResponse`). Single-tx flow: idempotency check → audit log → ticket lookup → branch on status → optional `accept_redemption` → store idempotent response. Always 200 OK.
- `devices.py` (new) — `POST /devices/register`, admin-only, one-shot plaintext bearer.
- `health.py` (new) — `GET /health`.

### `app/grpc/`
- `clients/fulfillment.py` — slimmed; only `record_redemption` remains. `validate_ticket` removed (the worker is the only caller).
- `service/sync.py` — added `SyncTicket` handler with stub-insert tolerance for late `SyncTenant`/`SyncBuyer`. All handlers version-guarded; never throw on stale. Documented inline that the version-guard *is* the idempotency story for sync RPCs (no `idempotency_keys` table use here).

### `app/workers/`
- **deleted** `replay.py`.
- `pushback.py` (new) — per-tenant drainer. Lists active tenants under `owner_session_scope` (the only app-side use of owner role, documented inline), then drains each tenant under `nucleus_services`. In-memory exponential backoff (base 2, cap 60s). Idempotency key `pushback:{redemption_id}:1` — fulfillment-core dedupes via its own table.

### `app/`
- `main.py` — lifespan boots logging → fulfillment client → gRPC sync server → pushback task. Mounts `/scan`, `/devices`, `/health`.
- `config.py` — added `admin_token` (alias `SCANNER_INGEST_ADMIN_TOKEN`).

### `tests/`
- `tests/conftest.py` — real-Postgres fixtures: tenant/buyer/device/ticket factories, autouse `_truncate_all`, `nucleus_services` and owner sessions, `StubFulfillment`.
- `tests/unit/` — `test_scan_service.py`, `test_device_auth.py`, `test_sync_receiver.py`, `test_idempotency.py`. All hit real Postgres; only the fulfillment gRPC client is stubbed.
- `tests/integration/` — `test_scan_flow.py`, `test_rls.py` (cross-tenant invisibility under nucleus_services), `test_push_back_worker.py`, `test_concurrent_duplicate_scan.py` (asyncio.gather two scans, asserts exactly one redemption row), `test_devices_register.py`.
- `tests/scenario/` — `conftest.py` skip-if-compose-missing, `test_e2e_redemption.py`, `test_e2e_double_scan.py`, `test_e2e_sync_chain_last.py`. The last one is a placeholder pending cross-service helpers from the root pipeline.

### Docs
- `services/scanner-ingest/README.md` — updated public-surface section to reflect `/devices/register`, `/health`, and gRPC `SyncTicket`.

## Test runs

The sandbox this work was done in does not have Python 3.12 + `grpcio-tools` + a live Postgres, so `make proto`, `pytest tests/unit tests/integration`, and `pytest tests/scenario` could not be executed here. The test files are written against the same fixtures and contracts the rest of the repo uses; the user must run them once the root compose stack is up. See "Known gaps" below.

## Cross-service gap (other agents)

`proto/server/sync.proto` now has a `SyncTicket` RPC on `TenantSyncService`. The TypeScript receivers in **box-office**, **fulfillment-core**, and **support-core** need a no-op stub for it (return `{result: NOOP_STALE, current_version: 0}`) so their gRPC servers don't fail unimplemented when identity-core fans out. This is tracked here and is the responsibility of those services' agents.

## Deviations / decisions

- **redemption_token surrogate.** scanner-ingest doesn't store plaintext scan codes (only sha256), so the push-back worker passes `ticket.scan_code_hash` as the `redemption_token` field on `RecordRedemption`. fulfillment-core needs to accept the hash form, or we need a separate field. Flagged.
- **Owner role in the worker.** The pushback worker uses `owner_session_scope` exactly once per tick to `SELECT id FROM tenants WHERE status='active'`. Doing this under nucleus_services would require a special cross-tenant policy that isn't worth the surface area for an interview repo. Documented inline in `pushback.py`.
- **Per-tx GUCs, not connect-time.** `session_scope` sets role + GUCs via `SET LOCAL` inside the transaction, not via a SQLAlchemy `connect` event listener. Connect-time state is invisible to pgbouncer in transaction-pool mode and would silently break RLS. Documented inline in `engine.py`.
- **Sync RPCs do not use the idempotency_keys table.** The version-guard *is* the dedupe — replaying an old `SyncTicket` is a no-op because `incoming.version <= local.version`. `POST /scan` is the only handler that uses the idempotency_keys table.

## Known gaps / TODOs

- TS receivers need no-op `SyncTicket` stubs (see Cross-service gap).
- `tests/scenario/test_e2e_redemption.py` skips its push-back assertion until the root pipeline provides a fulfillment-core "get ticket status" helper.
- `tests/scenario/test_e2e_sync_chain_last.py` is a placeholder skipping until the root pipeline provides cross-service `CreateTenant` + projection-poll helpers.
- `make proto`, unit, integration, and E2E test runs were not executed in the sandbox where this code was written. User must run them on the compose stack.
- `redemption_token` shape mismatch with fulfillment-core may need a contract follow-up.
