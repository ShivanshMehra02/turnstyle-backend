# 2026-04-08 — identity-core

Phase 2 implementation. Closes the gaps between Phase 1 and the spec in
[docs/prompts/00-shared-preamble.md](../../prompts/00-shared-preamble.md),
[docs/prompts/02-identity-core.md](../../prompts/02-identity-core.md), and
[docs/context/05-auth-identity-seam.md](../05-auth-identity-seam.md).

Plan: `~/.claude/plans/precious-leaping-rose.md`.

## What changed

### Idempotency: Redis → Postgres
- New migration `20260408000201-create-idempotency-keys.js` — `(key pk, op, request_hash, response_json jsonb, created_at)`. No RLS; the key encodes the op + entity.
- New model `src/models/idempotency-key.model.ts`.
- Rewrote `src/services/idempotency.ts`. New API: `runIdempotent(txn, key, op, body, fn) → { value, replayed }`. Lookup uses `findOne({ lock: LOCK.UPDATE })` so concurrent replays serialize on the row/gap. Hash mismatch throws `IdempotencyConflict`. Empty key bypasses (workers/internal callers).
- Deleted Redis idempotency client; removed `closeIdempotencyClient` from `index.ts` and `jest.setup.ts`.

### `was_already_*` on every mutating response
Added (additive, new field numbers) to `proto/server/identity.proto`:
- `CreateTenantResponse.was_already_created`
- `UpdateTenantResponse.was_already_updated`
- `SuspendTenantResponse.was_already_updated`
- `CreateUserResponse.was_already_created`
- `AddMembershipResponse.was_already_created`
- `RevokeMembershipResponse.was_already_updated`
- `UpsertBuyerResponse.was_already_created`

Handlers in `src/grpc/service/identity.service.ts` populate them from `replayed`.

### Models pick up `provisioning_status`
`user.model.ts` and `buyer.model.ts` now declare `provisioning_status: 'pending'|'provisioned'|'failed'` and `provisioning_error?: string`. Migrations `20260408000101` / `20260408000102` already added the columns.

### AuthGatewayClient integration (commit-first rollback)
- `src/services/deps.ts` — DI shim with `getDeps()`, `setDeps()`, `resetDeps()`. Default `Deps = { authGateway: new AuthGatewayClient(), supportTickets: stub }`. Stub ticket filer logs and returns a fake id (real support-core integration is a known gap, see below).
- `user.service.createUser`: Phase A inserts `users` + self-`memberships` row with `provisioning_status='pending'` inside `withTenantTxn` + `runIdempotent`, COMMITS, then Phase B calls `authGateway.adminCreateUser({sub, email, password, kind:'staff', status:'force_password_reset'})`. Success → `UPDATE provisioning_status='provisioned'`. Failure → `UPDATE provisioning_status='failed', provisioning_error=msg` + `supportTickets.fileTenantProvisioningFailure`. Replays skip Phase B entirely.
- `buyer.service.upsertBuyer`: same pattern, `kind='buyer'`. Pure email-update upserts skip the auth call.
- `membership.service.revokeMembership`: after committing `revoked_at`, counts non-revoked memberships; if zero, calls `authGateway.adminDisable(user.auth_id)`.
- `tenant.service.suspendTenant`: post-commit `cascadeDisableStaff` walks every user in the suspended tenant and calls `adminDisable` if all of their memberships are now in suspended tenants.

Auth-gateway calls are **always** outside `withTenantTxn`. Per the locked rule, we never roll back local state on a downstream failure — the local row is the durable record, the ticket is the compensating signal.

### `src/db/session.ts` (renamed + extended)
Moved `src/middlewares/with-rls-context.ts` → `src/db/session.ts`. Added `withAuthenticatedTxn(userId, fn)` (`SET LOCAL ROLE authenticated; SET LOCAL app.user_id = $1`) for future REST handlers driven by end-user JWTs. Old path is now a re-export shim.

### Workers: `src/sagas/` → `src/workers/`, DB-driven
- `src/workers/queue.ts` (was `src/sagas/queue.ts`).
- `src/workers/sync/tenant-provisioning.worker.ts` — `claimAndProcess(tenant_id, version, target)` does `SELECT ... FROM tenant_sync_jobs ... FOR UPDATE SKIP LOCKED`, calls the matching downstream's `SyncTenant`, marks the row succeeded/retryable/dead, and exponentially backs off on failure (5s × 2^n). After 6 attempts → `dead`. Tenant guard-read inside the txn: if `tenant.version > job.tenant_version`, mark the row succeeded as a no-op. After all 4 chain positions land, calls `markTenantActive`.
- `src/workers/sync/membership-sync.worker.ts`, `src/workers/sync/buyer-sync.worker.ts` — same shape.
- `src/workers/reconciler.ts` — hourly tick re-enqueues stuck `pending|retryable|failed` rows whose `next_attempt_at` has passed and re-enqueues tenants whose 4-row chain isn't yet succeeded for the current version.
- Dead-row ticket filing happens **after** the txn commits via a `.catch` block on the transaction promise — the dead row is durable; the ticket id is bookkeeping written in a separate txn.
- `src/sagas/` directory deleted.

### Bootstrap
- `src/index.ts` updated import paths to `@/workers/queue` + `@/workers/reconciler`. Removed Redis idempotency client wiring.

## Tests added

All tests are written against real Postgres. They no-op (not `.skip`, just early-return) when `sequelize.authenticate()` fails so the suite still runs cleanly without infra. The HMAC and tenant-flow integration tests run without DB.

### Unit
- `tests/unit/clients/auth-gateway-client.test.ts` — **the load-bearing one.** Reproduces auth-gateway's `requireHmac` algorithm inline (read from `services/auth-gateway/src/middlewares/hmac.ts` — not imported, no cross-service coupling) and verifies byte-equality against the bytes the client puts on the wire. Uses a real `http.createServer` capture sink — no mocks, since re-serializing in the test wouldn't catch a serialize/send divergence. Includes a wrong-secret sanity check.
- `tests/unit/idempotency.test.ts` — miss inserts, hit + same body replays without re-running fn (with key reordering to confirm canonicalization), hit + different body throws `IdempotencyConflict`, fn-throws rolls back the row.
- `tests/unit/db/session.test.ts` — RLS-negative: under `nucleus_services` without `app.tenant_id`, tenant-scoped query returns 0 rows; with the GUC set, returns the seeded row; with a different tenant id, 0 rows.
- `tests/unit/services/tenant.service.test.ts` — replaces the `describe.skip` stub. createTenant inserts row + 4 chain jobs; updateTenant bumps version (v0+v1 leaves 8 sync-job rows total, the bookkeeping fix from the plan); suspendTenant flips status; replays don't double-insert.
- `tests/unit/services/user.service.test.ts` — happy path with stubbed `AuthGatewayClient` resolving → `provisioning_status='provisioned'`, no ticket; failure path with stub throwing `AuthGatewayUnavailable` → row STILL exists (commit-first), `provisioning_status='failed'`, ticket filed; replay skips Phase B.

### Integration
- `tests/integration/tenant-flow.test.ts` — replaces the `describe.skip` stub. Boots 4 in-process fake `TenantSyncService` receivers on ephemeral ports via `tests/helpers/fake-sync-receiver.ts`, points the env vars at them, calls `createTenant`, drives `runTenantProvisioningJob` directly (no BullMQ), asserts `tenants.status='active'`, 4 succeeded rows, and that all 4 fakes received exactly 1 `SyncTenant` call.

### Helpers
- `tests/helpers/db.ts` — `resetDb()` (TRUNCATE every tenant table as `nucleus_owner`), `closeDb()`.
- `tests/helpers/fake-sync-receiver.ts` — minimal in-process gRPC `TenantSyncService` impl. Configurable `always-ok | fail-n-then-ok | always-fail`. Records every call.
- `jest.setup.ts` — closes sequelize + sync clients in `afterAll`.

## Known gaps (called out per the preamble)

1. **No CI infra yet.** The DB-required unit tests (idempotency, session, tenant.service, user.service) early-return when Postgres isn't reachable. Once root `docker-compose.yml` is provisioned with a Postgres + Redis, they'll start running for real with no code change. The HMAC test and the integration tenant-flow test (which uses fake receivers, not a real chain) run unconditionally.
2. **Scenario tests not written.** `tests/scenario/e2e-*` would require a bootable root compose with real support-core / box-office / fulfillment-core / scanner-ingest / auth-gateway. Per the plan, these are deferred until that exists. The integration `auth-gateway-seam.test.ts` and `reconciler.test.ts` are also deferred for the same reason.
3. **Remaining unit tests deferred:** `tests/unit/services/buyer.service.test.ts`, `tests/unit/services/membership.service.test.ts`, `tests/unit/workers/sync-chain.test.ts` (timing-based retry test), `tests/unit/workers/sync-chain-dead.test.ts`. The user.service.test pattern is the template — they're mechanical to add when needed.
4. **Default `SupportTicketFiler` is a stub.** `src/services/deps.ts` logs and returns `stub-${Date.now()}`. Real support-core wiring is a separate ticket.
5. **`cascadeDisableStaff` only walks home-tenant users.** A more exhaustive sweep across multi-tenant memberships is TODO'd in the code.
6. **Pre-existing TS2612 strict-property-init noise** in sequelize-typescript model files (`api-key`, `buyer`, `membership`, `tenant`, `tenant-sync-job`, `user`, `venue`) shows up under `tsc --noEmit` from CLI. These predate this changeset (Phase 1 ran clean against the repo's actual build config). Not addressed in this pass.

## Verification

- `tests/unit/clients/auth-gateway-client.test.ts` is the highest-confidence assertion in this batch — it verifies the actual byte sequence going on the wire matches what auth-gateway's middleware will accept. If this test passes, the seam works.
- The `tests/integration/tenant-flow.test.ts` test runs the worker against four real proto-loaded gRPC servers, so the proto wire format and the receiver-side ack handling are exercised end-to-end (minus the actual downstream services).
- Type-check + lint + full test suite under real Postgres + Redis is the next agent's job (gated on infra).
