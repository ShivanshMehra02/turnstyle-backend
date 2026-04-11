# scanner-ingest

The on-site scanner ingestion service. Runs at venues, accepts scan events from staff at the gate, and validates + records redemptions against `fulfillment-core` over gRPC.

## Stack

**Python 3.12, FastAPI, SQLAlchemy async, `grpcio` / `grpcio-tools`.** FastAPI for the `POST /v1/scans` REST surface, SQLAlchemy async for local storage and the offline scan replay queue, `grpcio` for both the `FulfillmentService` client and the `TenantSyncService` server.

Tests: **pytest + httpx** for HTTP, real `grpc.aio.server` mocks under `tests/mocks/` for gRPC. No class-level mocking — every cross-service call in tests travels through the real client against a real `127.0.0.1:0` counterparty.

Deliberate as the one Python service in the repo: it makes the state-sync protocol genuinely cross-language (every other receiver is TypeScript, this one is Python, on a byte-compatible protobuf contract), and it gives the senior round 1 the option of an alternate opening prompt — "walk me through what happens when a buyer scans a ticket at the gate" — that crosses Python → gRPC → Node + Sequelize. Both the Senior Backend JD and the (currently tabled) AI/ML JD name FastAPI, SQLAlchemy, and asyncio explicitly. See `backend/docs/architecture/STACKS.md`.

## Responsibilities

* Accept scan events via `POST /v1/scans` (REST, staff-JWT auth). The hot path is **local-only**: it reads its own ticket projection, decides the verdict, writes a `redemptions` row, and returns. It never calls fulfillment-core inline.
* Run an async **push-back worker** that drains accepted redemptions to `fulfillment-core.RecordRedemption`. Commit-first rollback: a committed local redemption is never undone; the worker retries on failure.
* Implement the `TenantSyncService` gRPC server so identity-core/box-office/fulfillment-core can fan state into it. Receivers are version-guarded and tolerate parents arriving late (stub-insert pattern), since scanner-ingest is **last** in the sync chain.
* Auto-resolve a synthetic per-`(tenant_id, gate)` device row on first scan. The `Device` table survives as a logical "scanner station" identity for FK + audit purposes; there's no longer a physical handheld registration flow.

## Public surface

* `POST /v1/scans` — staff JWT auth (Cognito-shaped, verified against `auth-gateway` JWKS). Wire: `{qr, gate}` → `{result, ticketId?, redemptionId?, alreadyRedeemed, correlationId}`. `result` ∈ `accepted | rejected_unknown | rejected_revoked | rejected_already_redeemed`. Always 200; verdict is in the body. Idempotency anchor: `scan:{device_id}:{sha256(qr)}`, where `device_id = uuid5(NAMESPACE_DNS, "scanner-ingest/gate/{tenant_id}/{gate}")` — same gate retries collide and replay; different gates produce different anchors and walk the projection-status branch.
* `GET /health` — liveness + db ping.
* gRPC `TenantSyncService`: `SyncTenant`, `SyncUser`, `SyncMembership`, `SyncBuyer`, **`SyncTicket`** (added in v2 — proto edit on `proto/server/sync.proto`). All version-guarded, all return success on stale.

### Staff JWT contract

The `tenant_id` for a scan is read from the JWT, not the request body. Tokens must carry:

* `cognito:user_kind = "staff"` (else 403)
* `cognito:groups` containing at least one `tenant:<uuid>` entry (else 403)
* Standard `iss` / `aud` matching `JWT_ISSUER` / `JWT_AUDIENCE` (else 401)
* Valid RS256 signature against a key advertised by `AUTH_GATEWAY_JWKS_URL` (else 401)

The `tenant:<uuid>` group convention is the contract identity-core's `inviteStaff` flow must populate; this service is the first place in the repo to formalize it.

## Does not

* Does not issue tickets. That is `fulfillment-core`.
* Does not store QR plaintext. Only `sha256(qr)` is persisted (as `scan_code_hash` on `ticket_projections`). Push-back to fulfillment-core uses the same hash as the redemption token.
* Does not talk to `box-office`, `identity-core`, or `support-core` directly. Its only upstream is `fulfillment-core`, plus being a `TenantSyncService` receiver.

## Database setup

Hybrid pipeline: raw SQL phases under `infra/postgres/{001-create-users,002-scanner-schema-core,004-helpers-and-grants,seed}/` plus Alembic under `infra/postgres/003-alembic/`. `alembic.ini` at service root points `script_location` at the phase directory. Single entry point: `make db-setup` runs the phases in order via `psql` and `alembic upgrade head`. The admin-tenant seed lives inside the first Alembic revision. See `backend/docs/architecture/DB_SETUP.md` and `backend/docs/architecture/RLS.md`.

Alembic runs synchronously via psycopg v3 — `env.py` rewrites the `+asyncpg` URL tag to `+psycopg` because alembic itself has no async interface. Application traffic still uses asyncpg.

## Proto files

* `proto/client/fulfillment.proto` — `FulfillmentService` client contract.
* `proto/server/sync.proto` — `TenantSyncService` receiver contract, implemented in Python.
* `proto/common/common.proto` — shared primitives.

The protoc-generated Python stubs under `app/grpc/generated/` are **committed** to the repo so the runtime image boots from a clean checkout without `grpcio-tools`. Regenerate with `make proto` after editing the .proto files.
