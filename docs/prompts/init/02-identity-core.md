# Agent prompt — identity-core

**Read `docs/prompts/00-shared-preamble.md` first.**

You own `services/identity-core/` end-to-end. identity-core is the
authority for tenants, users, memberships, and buyers. It is the root
of the state-sync push chain and the only service that talks to
auth-gateway. This is the most load-bearing service on the platform
from a cross-service perspective — get the contracts right, get the
chain right, get the rollback rule right.

## Context specific to this service

- **You are authoritative** for `tenants`, `users`, `memberships`,
  `buyers`. Every other service holds a projection of the slices it
  cares about, synced via `TenantSyncService` RPCs.
- **The push chain**: `identity-core → support-core → box-office →
  fulfillment-core → scanner-ingest`. Sequential. support-core is
  first because the bootstrap-failure ticket has to land somewhere,
  and that somewhere has to already know the tenant. This is
  documented in `03-state-sync.md` and `SETUP.md` (gitignored — don't
  leak the full reasoning into committed files).
- **You own the identity ↔ auth seam.** You call auth-gateway via
  the `AuthGatewayClient` in `src/clients/auth-gateway-client.ts`.
  Auth-gateway NEVER calls you. The direction is locked.
- **Commit-first rollback rule.** Commit local DB rows before calling
  auth-gateway or enqueuing downstream sync jobs. On remote failure,
  mark `provisioning_status='failed'` on the local row, file a
  support ticket, let the reconciler retry. Do NOT roll back a
  committed local row.
- **Reconciliation safety net.** An hourly cron calls
  `ListTenantsModifiedSince` against yourself and re-fans-out to
  any downstream whose `local.version < authoritative.version`.

## What's already there

Models, migrations, `AuthGatewayClient` skeleton, service files
(`tenant.service.ts`, `user.service.ts`, `buyer.service.ts`,
`membership.service.ts`, `idempotency.ts`), test directory tree with
a few starter unit tests and one integration test. Workers directory
does NOT exist yet.

## What to build

1. **gRPC server** — `IdentityService` implementing every method in
   `turnstyle.identity.v1`: `CreateTenant`, `UpdateTenant`,
   `SuspendTenant`, `GetTenant`, `ListTenantsModifiedSince`,
   `CreateUser`, `AddMembership`, `RevokeMembership`, `GetUser`,
   `UpsertBuyer`, `GetBuyer`. Wire every method through an
   idempotency middleware that reads/writes `idempotency_keys`
   inside the same transaction as the write.

2. **Service-layer implementations** inside `src/services/*.service.ts`
   with the commit-first rollback rule applied at every auth-gateway
   call site:
   - `CreateTenant` — insert `tenants` row (status `pending`),
     insert 4 rows into `tenant_sync_jobs` (one per downstream),
     return. The worker picks up from there.
   - `CreateUser` (staff invite) — insert `users` + `memberships`
     with `provisioning_status='pending'`, commit, call
     `authGateway.adminCreateUser({kind:'staff', status:'force_password_reset'})`.
     On success: flip to `succeeded`. On failure: flip to `failed`,
     file a `TENANT_PROVISIONING_FAILURE` ticket via support-core,
     return success to the caller (the tenant creation partially
     succeeded — the ticket is the compensating signal).
   - `UpsertBuyer` — same pattern with `kind='buyer'`.
   - `AddMembership` — insert row, enqueue `SyncMembership` to the
     chain for the target tenant.
   - `RevokeMembership` — set `revoked_at`. If this was the user's
     LAST active membership, call `authGateway.adminDisable(sub)`.
     Do not delete the credential — audit trail.
   - `SuspendTenant` — flip tenant status, enqueue `SyncTenant`
     down the chain, and disable every staff user whose memberships
     are all now in suspended tenants.
   - `ListTenantsModifiedSince` — straight SELECT, used by the
     reconciler.

3. **State-sync worker** — create `src/workers/sync/` with a BullMQ
   queue processor:
   - Pull the oldest `pending` / `retryable` row from
     `tenant_sync_jobs` ordered by `chain_position ASC`.
   - Call the target service's `Sync*` RPC.
   - On success: mark `succeeded`, advance to the next chain position
     (insert the next job row or transition the existing one).
   - On failure: increment `attempt_count`, set `next_attempt_at`
     with exponential backoff, mark `retryable`. After N attempts,
     mark `dead` and file a support ticket, store the ticket id in
     `failure_ticket_id`.
   - When all 4 chain positions are `succeeded` for a tenant, flip
     `tenants.status` from `pending` to `active`.
   - The worker must be idempotent: restarting it mid-flight must
     not double-call any downstream.

4. **Reconciliation worker** — `src/workers/reconciler.ts`, runs
   hourly (cron interval). Calls `ListTenantsModifiedSince(now - 2h)`
   against itself (same-process, no RPC roundtrip), and for every
   tenant where any downstream's `version < authoritative`, enqueues
   a fresh sync job. This is the safety net for missed pushes from
   the normal path.

5. **Membership-aware RLS middleware.** Every handler runs under
   `nucleus_services` with `SET LOCAL app.tenant_id`, or under
   `authenticated` with `SET LOCAL app.user_id` when the caller is
   a JWT-authenticated end user. The connection wrapper belongs in
   `src/db/session.ts` — the pattern is: grab a connection from the
   pool, begin a transaction, set the GUCs, run the handler, commit
   or rollback, release. If you forget any of those steps, RLS
   silently returns zero rows. Write the wrapper carefully and add
   a test that asserts the failure mode.

6. **`provisioning_status` migration** — add the column to `users`
   and `buyers` if it doesn't exist yet, as a NEW migration file.
   Values: `pending | succeeded | failed`. Default `succeeded` for
   backfilled rows (migration runs before any auth-gateway wiring
   is live).

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `services/tenant.service.test.ts` — CreateTenant creates the row
  and enqueues 4 chain jobs; UpdateTenant bumps the version;
  SuspendTenant triggers the cascade.
- `services/user.service.test.ts` — CreateUser happy path + remote
  failure path. Assert the local row has `provisioning_status='failed'`
  and a support ticket was filed (mock support client) after forced
  auth-gateway failure.
- `services/buyer.service.test.ts` — same.
- `clients/auth-gateway-client.test.ts` — HMAC signing produces the
  same bytes as auth-gateway's `requireHmac` middleware expects.
  This is the single highest-risk integration point; the test must
  import auth-gateway's middleware directly (via a test-only
  package path) OR reproduce the exact algorithm from scratch and
  assert byte-equality. No mocks.
- `workers/sync-chain.test.ts` — a fake downstream that succeeds
  on the third attempt; assert exponential backoff and the
  `succeeded` final state.
- `workers/sync-chain-dead.test.ts` — a fake downstream that always
  fails; assert `dead` state and ticket filed.
- `db/session.test.ts` — the RLS middleware: without `app.tenant_id`
  set, a tenant-scoped query returns zero rows under
  `nucleus_services`. With it set, it returns the expected row. A
  query for a different tenant's row returns zero.
- `idempotency.test.ts` — same key + same body returns the stored
  response; same key + different body errors; new key + new body
  writes the row.

### Integration tests (`tests/integration/`)
- `tenant-flow.test.ts` — against a real Postgres: `CreateTenant`
  via the gRPC server, walk the chain through 4 fake downstreams
  (boot each as an in-process fake), assert `tenants.status` flips
  to `active` after all 4 succeed.
- `auth-gateway-seam.test.ts` — against a real Postgres AND a real
  auth-gateway running in another container (use the root compose):
  create a staff user via `CreateUser`, assert the credential row
  exists in auth-gateway's DB with the right `sub`, `kind`, and
  `status='force_password_reset'`. Kill the auth-gateway container,
  run `CreateUser` again, assert the local row has `provisioning_status
  ='failed'` and a ticket was filed. Bring auth-gateway back, run
  the reconciler, assert it flips to `succeeded`.
- `reconciler.test.ts` — seed a tenant, manipulate a downstream's
  projection to be behind, run the reconciler, assert it catches up.

### E2E scenarios (`tests/scenario/`)
- `e2e-tenant-provisioning.test.ts` — full happy path: CreateTenant,
  watch the chain propagate through all 4 REAL downstream services
  (support-core, box-office, fulfillment-core, scanner-ingest), assert
  every service has the tenant projection at the right version, assert
  `tenants.status='active'` at the end.
- `e2e-tenant-bootstrap-failure.test.ts` — force box-office's
  `SyncTenant` to fail. Assert: support-core HAS the tenant (it was
  first in the chain, the ticket lands), support-core receives a
  `TENANT_PROVISIONING_FAILURE` ticket, `tenants.status` is still
  `pending`, `tenant_sync_jobs` has a `dead` row with a
  `failure_ticket_id` pointing at the support ticket. Then fix
  box-office, run the reconciler, assert the chain completes.
- `e2e-staff-login.test.ts` — CreateTenant + CreateUser via
  identity-core, then hit auth-gateway's `/sign-in` directly with
  the new staff credentials and the password-reset flow, assert the
  access token contains the right `sub`, `cognito:groups`, and `aud`.

## Done when

Everything in the shared preamble's "done" section is true for this
service, plus: the root `docker-compose.yml` can boot identity-core
alongside the other services and the E2E tests pass against that
stack. If the compose file doesn't exist yet, document the skip in
your changelog and flag it as blocking the E2E suite.
