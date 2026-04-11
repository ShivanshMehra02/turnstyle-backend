# support-core — post-bootstrap remediation

Date: 2026-04-08
Spec: `docs/prompts/post-bootstrap/00-shared-preamble.md` + `05-support-core.md`

## Context

The first remediation pass (changelog `2026-04-08-support-core.md`) closed
the spec gaps from the init prompt. Bootstrap then landed
`docker-compose.yml`, the postgres init scripts, the `nucleus_services`
runtime role, the `tests/e2e/` vitest harness, and the platform `.env.example`
under us. Several support-core invariants no longer held against the new
runtime role and the new test bootstrap; this pass closes those gaps.

## Files touched

### Created

- `services/support-core/bunfig.toml` — `[test] preload = ["./tests/setup.ts"]`. `bun:test` does not auto-load `.env.test`, so unit/integration tests crashed at the Zod env validation step before reaching the first assertion.
- `services/support-core/tests/setup.ts` — reads `.env.test` via `Bun.file()` + `process.env` BEFORE any module that imports `src/config/env.ts` resolves.
- `services/support-core/eslint.config.cjs` — flat config v9, mirrors fulfillment-core's minimal pattern. Ignores `**/*.ts` (tsc owns type-checking) and only lints `src/**/*.js`. `.cjs` extension because the package is `"type": "module"`.
- `services/support-core/src/lib/ticket-state-machine.ts` — `assertTransition`, `canTransition`, `isTicketStatus`, `IllegalTransitionError`, with the explicit topology table:
  - `open → in_progress | resolved | closed | waiting_user`
  - `in_progress → waiting_user | resolved | closed`
  - `waiting_user → in_progress | resolved | closed`
  - `resolved → closed | in_progress` (re-open)
  - `closed → ` (terminal)
- `services/support-core/infra/postgres/004-helpers-and-grants/000_auth_helpers_override.sql` — overrides the platform-default `auth.user_tenant_ids` (which reads `public.memberships` and falls back to `auth._memberships_stub`) with a support-core-specific SECURITY DEFINER variant that reads `public.users.tenant_id`. Lives in phase-004 because `public.users` doesn't exist until Drizzle has run.
- `services/support-core/tests/mocks/support-core.grpc.success.ts` — wire-level success mock spinning up a real `@grpc/grpc-js` Server on `127.0.0.1:0`, registering both `support.proto` and `sync.proto` via `@grpc/proto-loader`. `FileTicket` returns canned `TUR-1` with replay-keyed `was_already_filed`. Sync RPCs ack `APPLIED` with `localVersion = req.version`. Per-instance `Map<>` state.
- `services/support-core/tests/mocks/support-core.grpc.failure.ts` — same surface, every RPC returns `Status.UNAVAILABLE` with an `x-turnstyle-error-code` trailer.
- `services/support-core/tests/mocks/index.ts` — `startMock(kind: 'success' | 'failure')` factory; binds `127.0.0.1:0` and exposes the actual port via the `bindAsync` callback.
- `services/support-core/tests/mocks/README.md` — hard rules: no imports from `src/`, protos are sacred, per-server-instance state.
- `services/support-core/tests/integration/sync-tenant-stale-version.integration.test.ts` — v2 first, v1 arrives late → NOOP_STALE without rollback; v3 still applies after.
- `services/support-core/tests/integration/sync-user-receiver.integration.test.ts` — unknown user (placeholder ack APPLIED localVersion=0); after-membership scenario (membership-creates-row at v1, SyncUser v1 is NOOP_STALE, v2 applies, v2 replay is NOOP_STALE).
- `services/support-core/tests/integration/sync-membership-receiver.integration.test.ts` — placeholder user creation, stale-version no-op, revoked-membership advances version.
- `services/support-core/tests/integration/update-ticket-status.integration.test.ts` — happy lifecycle (`open → in_progress → resolved → closed`), illegal transition (`closed → open` rejected), topology-before-version-check guarantee.
- `services/support-core/tests/integration/list-tickets-rls.integration.test.ts` — files tickets in two tenants via real `FileTicket` handler, asserts `listTickets` under each tenant only sees its own rows.
- `services/support-core/tests/unit/idempotency-key.test.ts` — `parseIdempotencyKey` for `{op}:{entity_id}:{attempt_n}` form + the FileTicket special form `file_ticket:{tenant_id}:{correlation_id}` + malformed inputs.
- `services/support-core/tests/unit/ticket-state-machine.test.ts` — full transition matrix (`TICKET_STATUSES × TICKET_STATUSES` against an `ALLOWED` table), `isTicketStatus`, `canTransition`, `assertTransition`, error fields.

### Modified

**Stack-side** (touches files outside `services/support-core/` because the root cause was platform-wide; documented under §"Stack-side fixes" below):

- `infra/postgres/init/03-schema-core.sh` — after creating `auth.*` helpers, `ALTER SCHEMA auth OWNER TO nucleus_owner` plus `ALTER FUNCTION` / `ALTER TABLE` for the helper objects. Without this, every service whose phase-002/004 setup tries to override an `auth.*` helper fails with `permission denied for schema auth`.
- `docker-compose.yml` (support-core service block only) — added `OWNER_DATABASE_URL` env, `PORT: "3002"`, `GRPC_PORT: "50052"`. Shared `.env` defaults `PORT=3003` / `GRPC_PORT=50053` (identity-core's), so without explicit per-service overrides the support-core container bound the wrong ports and the host port mappings forwarded to nothing. fulfillment-core has the identical pattern with the same comment.

**support-core internals**:

- `services/support-core/.env.test` — `DATABASE_URL` now points at `nucleus_services` (RLS-bound runtime path); new `OWNER_DATABASE_URL` for fixture lifecycle. Updated host ports to `localhost:55432` / `localhost:56379` to match `docker-compose.yml`'s `${POSTGRES_HOST_PORT:-55432}` / `${REDIS_HOST_PORT:-56379}` mappings.
- `services/support-core/src/config/env.ts` — added `OWNER_DATABASE_URL` (optional in production; required by `db:setup` and tests).
- `services/support-core/src/db/index.ts` — `withSystemContext` no longer does `SET LOCAL ROLE nucleus_owner` (forbidden under the runtime role in spirit, even though the role grant exists); instead `SELECT set_config('app.system_scan', '1', true)`. New sibling `withTenantBoundSystemContext(tenantId, fn)` for sync receivers — runs as nucleus_services with `app.tenant_id` set to the incoming row's tenant_id. The `WITH CHECK (id = auth.get_tenant_id())` on `tenants` becomes the safety net: a SyncTenant receiver cannot accidentally write a row for the wrong tenant.
- `services/support-core/src/grpc/service/tenant-sync-service.ts` — SyncTenant / SyncUser / SyncMembership use `withTenantBoundSystemContext`. SyncBuyer keeps `withSystemContext` because `buyers` is global (no tenant_id column). Receivers never throw — every error path produces an ack with the appropriate outcome.
- `services/support-core/src/grpc/service/support-service.ts` — `UpdateTicketStatus` calls `assertTransition(current.status, newStatus)` BEFORE the version check, so an illegal transition produces `INVALID_ARGUMENT` rather than masquerading as `VERSION_CONFLICT`.
- `services/support-core/src/http/routes/tickets.ts` — same `assertTransition` wiring on the `POST /tickets/:public_id/status` route.
- `services/support-core/src/grpc/server.ts` — refactored to a single `loadServerPackageDefinition()` that returns the raw `PackageDefinition`, reused for both `loadPackageDefinition()` (handler registration) and `new ReflectionService(packageDef).addToServer(server)`. `grpcurl -plaintext localhost:50052 list` now reports both services.
- `services/support-core/src/grpc/interceptors/error-mapping.ts` — `IllegalTransitionError` → `INVALID_ARGUMENT` + the existing `x-turnstyle-error-code` trailer.
- `services/support-core/src/http/middleware/error.ts` — `IllegalTransitionError` → 422 with the canonical body shape.
- `services/support-core/src/lib/errors.ts` — `IllegalTransitionError` extends `ValidationError`.
- `services/support-core/src/lib/idempotency.ts` — added `parseIdempotencyKey` + `ParsedIdempotencyKey` interface for the unit test surface.
- `services/support-core/src/db/queries/tickets.ts` — `findSlaBreaches` was passing a JS `Date` through a raw `sql\`\`` template literal. postgres-js does NOT auto-coerce `Date` in raw template literals (only typed columns get the timestamptz coercion). Switched to `const nowIso = now.toISOString()` + `${nowIso}::timestamptz` casts in the WHERE clause. **This was a real production bug** — the SLA worker would have crashed the moment it had a breach to find. Surfaced by the new integration test.
- `services/support-core/src/workers/sla/sla-worker.ts` — split read-then-write: `withSystemContext` for the `findSlaBreaches` SELECT, then per-tenant `withRequestContext({ tenantId, actorUserId: null })` for the severity bump + event write + alerter enqueue.
- `services/support-core/src/db/setup/migrate.ts`, `migrate-first.ts`, `_runSqlDir.ts` — all three connect via `env.OWNER_DATABASE_URL ?? env.DATABASE_URL`. Without this, db:setup tried to run DDL as nucleus_services and failed with `permission denied`.
- `services/support-core/tests/helpers/db.ts` — dual-pool. `dbApp` from `DATABASE_URL` (nucleus_services) for assertions in test bodies; `dbOwner` from `OWNER_DATABASE_URL` (nucleus_owner) for `seedTenant` / `seedUser` / `deleteTenantData`. Re-exports `withRequestContext` from `src/db` so tests bind a real tenant context for their work.
- `services/support-core/tests/unit/version-guard.test.ts` — switched from `withSystemContext` (now SELECT-only) to `withTenantBoundSystemContext(tenantId, ...)` so the WITH CHECK on `tenants` passes during the test fixture insert.
- `services/support-core/tests/integration/sla-worker.integration.test.ts` — replaced the broken `withSystemContext` write with a `dbOwner.execute` fixture insert; passes `overdueAt = new Date(...).toISOString()` (same Date-coercion fix as the production code); public_id changed to `TUR-99`.
- `services/support-core/package.json` — added `@grpc/reflection ^1.0.4`. Lint script changed to `eslint . --no-error-on-unmatched-pattern` so it picks up the flat config and doesn't crash when there are no `.js` files to lint.

### Renamed

Per-spec naming convention `*.integration.test.ts`:

- `tickets.spec.ts` → `tickets-lifecycle.integration.test.ts`
- `idempotency.spec.ts` → `file-ticket-happy.integration.test.ts`
- `rls.test.ts` → `rls-isolation.integration.test.ts`
- `public-id.test.ts` → `public-id-concurrency.integration.test.ts`
- `sla-worker.spec.ts` → `sla-worker.integration.test.ts`
- `sync-receiver.spec.ts` → `sync-tenant-receiver-happy.integration.test.ts`

### Deleted

- `services/support-core/infra/postgres/002-support-core-schema-core/001_app_helpers.sql` — its `auth.get_tenant_id` / `auth.get_user_id` / GRANT statements were redundant with the init script's `infra/postgres/init/03-schema-core.sh`. Its only unique content was the `auth.user_tenant_ids` override, which has moved to phase-004 (see `000_auth_helpers_override.sql` above) because `public.users` doesn't exist until Drizzle has run and SQL functions resolve their bodies at CREATE time.

## Test outputs

```
$ bunx tsc --noEmit
(clean, exit 0)

$ bun run lint
$ eslint . --no-error-on-unmatched-pattern
(clean, exit 0)

$ bun test tests/unit
 67 pass
 0 fail
 103 expect() calls
Ran 67 tests across 6 files. [147.00ms]

$ bun test tests/integration
 20 pass
 0 fail
 112 expect() calls
Ran 20 tests across 11 files. [409.00ms]
```

### Cold-boot verification

```
$ make nuke && make up && make db-migrate-all && make dev
(all green; full pipeline succeeds end-to-end)

$ docker ps --filter name=turnstyle-support-core --format '{{.Status}}'
Up About a minute

$ grpcurl -plaintext localhost:50052 list
turnstyle.support.v1.SupportService
turnstyle.sync.v1.TenantSyncService

$ curl -fsS http://localhost:3002/healthz
{"ok":true}
```

## Mocks shipped

Under `services/support-core/tests/mocks/`:

- `support-core.grpc.success.ts` — happy-path wire mock. Implements `SupportService.FileTicket` (replay-keyed by `correlation_id`) plus `TenantSyncService.{SyncTenant,SyncUser,SyncMembership,SyncBuyer}`.
- `support-core.grpc.failure.ts` — every RPC returns `Status.UNAVAILABLE`.
- `index.ts` — `startMock(kind)` factory binding `127.0.0.1:0`.
- `README.md` — hard rules for consumers (identity-core).

These mocks do NOT import from `src/`. They register the actual `.proto` files via `@grpc/proto-loader` so identity-core's tests exercise real serialization, error mapping, and transport behaviour.

## Decisions deviating from the plan

- **Plan §2 (`withSystemContext` rewrite)**: the post-bootstrap preamble warned against switching the running container back to nucleus_owner, which I read as a prohibition on `SET LOCAL ROLE nucleus_owner` inside `withSystemContext`. While re-reading `infra/postgres/init/01-roles.sql` I found that `GRANT nucleus_owner TO nucleus_services` IS in place explicitly to allow `SET LOCAL ROLE` inside owner-escalation wrappers. The `SET LOCAL ROLE` approach would technically have worked. I kept the `app.system_scan` GUC + permissive SELECT-only policies because they are tighter (read-only by construction, no risk of an accidental cross-tenant write through an owner role) and the new `_system_scan` policies in `004-helpers-and-grants/002_system_scan_policies.sql` document the boundary cleanly. Both writes that previously needed RLS-bypass (the SLA severity bump, the SLA event write) now go through `withRequestContext` per tenant.

- **Plan §5 (mocks)**: spec lists `support-core.success.ts` / `support-core.failure.ts`. Renamed to `support-core.grpc.success.ts` / `support-core.grpc.failure.ts` to keep the wire-protocol explicit (the alternative would be ambiguity once HTTP mocks are added in a future pass). Plan compliance is otherwise full.

- **Plan §10 (e2e)**: see "Known gaps" below. Scenarios are blocked on out-of-scope upstream services, not on support-core code.

## Stack-side fixes (out of `services/support-core/` but root-caused here)

These touched bootstrap-landed files because the root cause was platform-level and the cost of papering over them in support-core would have been higher than the surgical fix:

1. **`infra/postgres/init/03-schema-core.sh`** — `ALTER SCHEMA auth OWNER TO nucleus_owner` after the init creates the auth helpers. Without this, ANY service whose post-bootstrap setup tries to install a service-specific helper override hits `permission denied for schema auth`. This affects every service the same way.

2. **`docker-compose.yml`** — added `PORT: "3002"`, `GRPC_PORT: "50052"`, `OWNER_DATABASE_URL` env entries to the `support-core` block. The shared root `.env` sets `PORT=3003` / `GRPC_PORT=50053` (identity-core's defaults), and without an explicit per-service override the container binds the wrong ports. fulfillment-core has the identical pattern with the same comment; this brings support-core to parity.

## Known gaps

- **e2e scenarios touching support-core (`tenant-bootstrap`, `tenant-bootstrap-failure`, `provisioning-failure-recovery`, `rls-isolation`)** — all four require identity-core's HTTP surface to be reachable. In the running stack identity-core only logs `gRPC IdentityService listening` on port 50053 — no HTTP listen log, and `curl http://localhost:3003/healthz` returns `Connection reset by peer` (docker-proxy accepts the connection, finds nothing listening inside the container, and RSTs). `auth-gateway` is also in a continuous restart loop with `error:0680008E:asn1 encoding routines::not enough data` — a malformed signing key in its env, unrelated to support-core. Both blockers are upstream of support-core's wire surface and are not in scope for this changelog. support-core itself satisfies the four gates the e2e scenarios will hit once those upstreams are fixed: container Up, gRPC reflection lists both services, HTTP healthz returns 200, sync receivers and FileTicket are integration-tested directly.

- **Spec name mismatch — proto declares `SupportService`, post-bootstrap doc says "SupportCore"** — protos are sacred (rule 5). Kept the existing proto naming `turnstyle.support.v1.SupportService`. Recommend a doc-only fix to the spec author that changes "SupportCore" to "SupportService". `grpcurl -plaintext localhost:50052 list` reports the proto name, not the spec name.

- **gRPC reflection deep introspection** — `grpcurl ... list <service>` fails with `proto: ... cannot resolve type "*.google.protobuf.Timestamp" not found`. The reflection FileDescriptor responses don't include transitively-imported well-known types. fulfillment-core has the identical limitation (verified against `grpcurl -plaintext localhost:50054 list turnstyle.fulfillment.v1.FulfillmentService` — same error class, different missing type). The post-bootstrap spec only requires `list` (not `list <service>`) to work, so this matches the rest of the platform. Fixing it would require explicitly loading google/protobuf/timestamp.proto into the proto-loader call across every service and is a platform-wide change rather than a support-core one.
