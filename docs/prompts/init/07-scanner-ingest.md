# Agent prompt — scanner-ingest

**Read `docs/prompts/00-shared-preamble.md` first.**

You own `services/scanner-ingest/`. This is the Python venue-scanner
service that accepts redemption scans from handheld devices, validates
them against local projections, and pushes confirmed redemptions back
to fulfillment-core. It is the LAST service in the state-sync chain
and the cross-language participant in `TenantSyncService`.

## Context specific to this service

- **Python (FastAPI + SQLAlchemy async).** Cross-language is
  deliberate — candidates in round 1 hit this boundary and have to
  reason about proto compilation for Python and the grpcio server
  implementation.
- **Redemption hot path must not call fulfillment-core.** Every
  lookup on scan (ticket validity, event state, device auth) hits
  local tables populated by sync pushes + an "issue" sync from
  fulfillment-core. Only AFTER recording locally does scanner-ingest
  push the redemption back to fulfillment asynchronously.
- **Unique `(tenant_id, scan_code_hash)` on ticket projections** is
  the idempotency anchor. A duplicate scan with the same code
  returns the existing redemption row.
- **Scan plaintext is never stored.** Only `scan_code_hash`. The
  submitted scan is hashed on receipt and compared.
- **Devices authenticate with a bearer token** whose hash is in
  `devices.bearer_token_hash`. Rotated by inserting a new row and
  revoking the old.
- **Last in the chain** means when identity-core pushes a new tenant,
  you are the last to see it. Your `SyncTenant` MUST tolerate being
  called before you've ever heard of the tenant (insert-then-update).

## What's already there

SQLAlchemy models for all 7 tables, alembic single-revision migration
with inline RLS, RLS helper module, `engine.py`, `base.py`, `main.py`,
some test directories. Handlers, the sync server, and the
redemption push-back worker are stubs.

## What to build

1. **FastAPI app** — `app/http/`:
   - `POST /scan` — takes `{scan_code, device_id, submitted_at,
     metadata}`. Auths the device. Hashes the scan code. Looks up
     the ticket projection. Decides `accepted | rejected_unknown |
     rejected_revoked | rejected_already_redeemed`. Writes the
     `redemption` row (on accept) and `scan_audit_log` row (always).
     Idempotent on `(device_id, scan_code_hash)`.
   - `POST /devices/register` — admin endpoint; registers a device
     and returns a bearer token (plaintext returned once, only hash
     stored).
   - `GET /health`.

2. **gRPC server** — `TenantSyncService` (cross-language piece).
   Python grpcio server. Implements `SyncTenant`, `SyncBuyer`,
   `SyncUser` (no-op), `SyncMembership` (no-op). Every handler is
   version-guarded. Additionally, scanner-ingest needs a way to
   receive `TicketIssued` / `TicketRevoked` projections from
   fulfillment-core — either extend `TenantSyncService` with a
   `SyncTicket` method (requires a proto change — get Abhi's
   approval) OR have fulfillment-core call a separate
   `SCAN-focused` RPC. Ask Abhi which path before touching protos.

3. **Redemption push-back worker** — async task that picks up
   redemption rows where `pushed_to_fulfillment_at IS NULL`, calls
   `fulfillment.RecordRedemption` via grpcio client, and stamps the
   timestamp on success. Retries on failure with exponential
   backoff.

4. **Device bearer auth middleware** — hashes the incoming bearer,
   looks up the device row, rejects if missing or revoked, stamps
   `last_seen_at`, attaches `device` to the request context.

5. **Session GUC connection wrapper** — SQLAlchemy event listener on
   `engine.connect` that runs `SET LOCAL role nucleus_services`,
   `SET LOCAL app.tenant_id = :tenant_id` for every tenant-scoped
   query. Same semantics as the TS services.

6. **Idempotency middleware** — for `POST /scan` and for every gRPC
   mutation. Uses the existing `idempotency_keys` table.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `test_scan_service.py` — every decision branch: accept,
  rejected_unknown, rejected_revoked, rejected_already_redeemed,
  duplicate-scan-idempotent-return, duplicate-within-ms race.
- `test_device_auth.py` — valid token, revoked, unknown, stale
  last_seen_at update.
- `test_sync_receiver.py` — SyncTenant stale/current/new versions.
- `test_idempotency.py` — standard.

### Integration tests (`tests/integration/`)
- `test_scan_flow.py` — against real Postgres (via testcontainers
  or docker compose): seed a ticket projection, submit a scan,
  assert the redemption row and audit log row.
- `test_rls.py` — tenant-isolated queries: query without
  `app.tenant_id` returns zero rows.
- `test_push_back_worker.py` — seed a redemption with
  `pushed_to_fulfillment_at IS NULL`, run the worker against a fake
  fulfillment server, assert the timestamp is stamped.
- `test_concurrent_duplicate_scan.py` — two devices scan the same
  code at "the same time". Exactly one `redemption` row exists,
  both requests return "accepted" semantics (first one mutates,
  second returns the existing row).

### E2E scenarios (`tests/scenario/`)
- `test_e2e_redemption.py` — booted against real fulfillment-core
  and real identity-core: provision a tenant through the sync chain,
  issue a ticket via fulfillment, scan it via scanner-ingest, assert
  the redemption is recorded locally AND pushed back to fulfillment
  (fulfillment's ticket status becomes `redeemed`).
- `test_e2e_double_scan.py` — scan, scan again. First returns
  `accepted`, second returns `already_redeemed`. Fulfillment shows
  one redemption.
- `test_e2e_sync_chain_last.py` — CreateTenant via identity-core,
  watch the push chain, assert scanner-ingest is the LAST to get
  the projection, assert the tenant flip to `active` waits for
  this service.

## Done when

Shared preamble's "done" passes. Python tests run via `pytest`.
Cross-language E2E with the TS services works via the root compose.
