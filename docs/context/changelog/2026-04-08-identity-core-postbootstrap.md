# identity-core — post-bootstrap pass (2026-04-08)

Closes the gap between the init/Phase-2 work (which landed schema,
migrations, sequelize models, gRPC handlers, idempotency-in-the-txn,
commit-first auth-gateway integration, DB-driven workers, and a first
pass of real-DB tests) and a service that actually boots from cold,
honors the post-bootstrap mock-counterparties pattern, and matches the
test file names the spec calls out.

The Phase-2 changelog at
[2026-04-08-identity-core.md](docs/context/changelog/2026-04-08-identity-core.md)
stays untouched; this file documents what changed on top of it.

## Inherited failures fixed

### F1 — Container did not boot (1 of 3): `useDefineForClassFields`

[services/identity-core/tsconfig.json](services/identity-core/tsconfig.json)
adds `"useDefineForClassFields": false`. Phase 2 left ES2022 + the
sequelize-typescript decorator-only field declaration pattern colliding
with the base `Model` class (12 TS2612 errors across 8 model files).
With this flag, sequelize-typescript's bare-field-with-decorator pattern
keeps working. Zero runtime impact, sequelize-typescript-recommended
path. Verified `tsc --noEmit` is silent and the runtime container loads
its compiled JS. The alternative (12 `declare` keyword edits) was 12×
the churn for the same effect.

### F2 — Container did not boot (2 of 3): `tsc-alias` rewriter missing

`tsconfig.json` declares `paths` (`@/*`, `@env`) for the source layout,
but the build script ran bare `tsc`, which leaves `require('@env')`
literally in the compiled output. Node has no built-in path-alias
resolver, so the runtime container hit:

    Error: Cannot find module '@env'
    Require stack:
    - /app/dist/index.js

Fix: install
[`tsc-alias`](services/identity-core/package.json:55) as a devDep, and
update the build script to:

    rm -rf dist && tsc && tsc-alias -p tsconfig.json

The `cp -r src/proto dist/proto` step from Phase 2 was dropped because
the proto-loader resolves `path.resolve(__dirname, '../../proto')` from
`/app/dist/grpc/proto-loader.js` → `/app/proto`, NOT `/app/dist/proto`.
The right fix is on the Dockerfile side (see F3).

### F3 — Container did not boot (3 of 3): proto files in wrong location

[services/identity-core/infra/docker/Dockerfile](services/identity-core/infra/docker/Dockerfile)
runtime stage now copies `/app/proto` from the build stage. The proto
files live at `services/identity-core/proto/` (top level, not under
`src/`), so after the build stage's `COPY . .` they are already at
`/app/proto`. The proto-loader's `__dirname`-relative path then
resolves correctly inside the runtime container.

### F4 — BullMQ "Queue name cannot contain :"

Phase 2 named queues `identity-core:tenant-provisioning` etc. BullMQ
reserves `:` as the redis key separator and refuses such names. Fixed
in [src/workers/queue.ts](services/identity-core/src/workers/queue.ts)
by switching the separator to `.` everywhere. **Job names** can still
contain `:` (`tenant:${id}:v${version}`) — the restriction is queue
names only.

### F5 — `nucleus_services` cannot `SET LOCAL ROLE nucleus_owner`

Phase 2 introduced `withOwnerTxn` that escalates inside a transaction
with `SET LOCAL ROLE nucleus_owner`. The runtime container connects as
`nucleus_services`, which by default does not have the `nucleus_owner`
role granted. The bootstrap `CreateTenant` path failed with
`permission denied to set role "nucleus_owner"`.

Fixed in two places:

- [infra/postgres/init/01-roles.sql](infra/postgres/init/01-roles.sql)
  appends `GRANT nucleus_owner TO nucleus_services` to the platform-
  roles DO block. This is the load-bearing fix — `make nuke` now
  produces a healthy cluster.
- [services/identity-core/tests/helpers/db.ts](services/identity-core/tests/helpers/db.ts)
  `resetDb()` issues the same `GRANT` on every reset. Idempotent and
  cheap; lets test runs against a stale volume self-heal without
  forcing operators into `make nuke`.

The trust boundary stays unchanged: application code only escalates
through `withOwnerTxn`. The grant just makes the wrapper actually work.

### F6 — Mocks could not override `sync.client` URLs after import

[src/grpc/clients/sync.client.ts](services/identity-core/src/grpc/clients/sync.client.ts)
captured `process.env.SUPPORT_CORE_GRPC_URL` etc. at module-load time
and cached one client per receiver name. Once the application code was
imported into a test, no mock could redirect traffic — the cached
client was already pointing at the real (or undefined) URL.

Refactored to look up env vars per call and key the cache by URL. A
test that flips `SUPPORT_CORE_GRPC_URL` between two mocks gets a fresh
client per URL value, with the old client still cached for any
in-flight call that hasn't drained.

### F7 — `AuthGatewayClient` captured env at construction

Same problem in
[src/clients/auth-gateway-client.ts](services/identity-core/src/clients/auth-gateway-client.ts).
The constructor read `env.AUTH_GATEWAY_URL` and `env.INTERNAL_ADMIN_HMAC_SECRET`
once. Refactored to lazy-read via getters that prefer constructor args,
then `process.env`, then the validated `env` object. HTTP mocks can
now rewrite the env vars and have the next call hit them.

## Test connection plumbing (`nucleus_services` runtime)

Phase 2 tests assumed `DB_USERNAME=postgres`. Post-bootstrap, the
runtime DB user is `nucleus_services`, and tests must connect the same
way to exercise RLS faithfully. New plumbing:

- [services/identity-core/jest.setup.ts](services/identity-core/jest.setup.ts)
  sets `DB_USERNAME=nucleus_services`, `DB_PASSWORD=nucleus_services_dev`
  before any `import @env` resolves.
- [tests/helpers/db.ts](services/identity-core/tests/helpers/db.ts)
  is rewritten as a side-channel: it opens a SECOND `pg.Pool` as
  `nucleus_owner` for `TRUNCATE`/seed only, completely separate from
  the main sequelize connection the handler under test uses.
  `resetDb()` truncates `tenant_sync_jobs, memberships, users, buyers,
  tenants, idempotency_keys` with `RESTART IDENTITY CASCADE`.
  `seedTenant()` inserts a tenant via the owner pool. `dbAvailable()`
  is a soft probe used by every integration test to skip itself when
  postgres isn't running, so unit tests can run on a clean laptop
  without docker.
- Application tests **never** call `resetDb()` from inside a test body
  to "fix" RLS visibility — the sole way RLS is exercised is through
  the production wrappers `withTenantTxn` / `withAuthenticatedTxn`.
- `@types/pg` was added as a devDep — Phase 2 used `pg` from a helper
  but never declared the types, so ts-jest blew up at compile time on
  the new helper.

## `enqueue` refactored into the deps DI shim

Phase 2 service tests used `jest.mock('@/workers/queue', ...)` to dodge
Redis. The post-bootstrap rule is "no mocks at the client class level."
A jest module mock of an internal module is technically not a class
mock, but it has the same drift problem: production code paths and
test code paths diverge invisibly.

Resolution: extend `Deps` with a third member, `enqueue: Enqueuer`:

```ts
export interface Enqueuer {
  tenantProvisioning(job: TenantProvisioningJob): Promise<void>;
  membershipSync(job: MembershipSyncJob): Promise<void>;
  buyerSync(job: BuyerSyncJob): Promise<void>;
}
```

The default impl lazy-`require`s `@/workers/queue` so tests that don't
need Redis don't pull `ioredis` into the bundle. Service files
([src/services/tenant.service.ts](services/identity-core/src/services/tenant.service.ts),
[src/services/user.service.ts](services/identity-core/src/services/user.service.ts),
[src/services/buyer.service.ts](services/identity-core/src/services/buyer.service.ts),
[src/services/membership.service.ts](services/identity-core/src/services/membership.service.ts))
all switched from `enqueueTenantProvisioning(...)` direct imports to
`getDeps().enqueue.tenantProvisioning(...)`. Tests pass a no-op enqueue
via `setDeps({ enqueue: { tenantProvisioning: async () => {}, ... } })`
in `beforeEach`.

## Mock counterparties shipped

11 files under
[services/identity-core/tests/mocks/](services/identity-core/tests/mocks/),
each implementing the **wire** surface (proto for gRPC, HTTP routes for
HTTP) — never a client class mock.

### gRPC engine + 8 wrappers

| file | purpose |
|---|---|
| [_grpc-engine.ts](services/identity-core/tests/mocks/_grpc-engine.ts) | Wraps the existing `tests/helpers/fake-sync-receiver.ts`. Exposes `startMock(serviceName, kind)` that maps service name → env var slot, starts a fake receiver, rewrites the env, and returns `{ port, url, calls, setBehavior, stop }`. `stop()` restores the previous env var value. |
| `support-core.grpc.{success,failure}.ts` | One-liner per-service entry point; the `failure` variant returns `grpc.status.UNAVAILABLE`. |
| `box-office.grpc.{success,failure}.ts` | Same. |
| `fulfillment-core.grpc.{success,failure}.ts` | Same. |
| `scanner-ingest.grpc.{success,failure}.ts` | Same. |

The 4 receivers share an identical proto, so one engine handles all
four. The per-service files exist so test imports document intent
(`startBoxOfficeMockSuccess` reads better than `startMock('box-office', 'success')`).

`failure` deliberately returns `UNAVAILABLE`, NOT `PARENT_MISSING` —
the latter is a stale-version no-op signal from the receiver side, not
a transport failure.

### HTTP mocks for auth-gateway

| file | purpose |
|---|---|
| [auth-gateway.http.success.ts](services/identity-core/tests/mocks/auth-gateway.http.success.ts) | Implements every `/_internal/admin/users*` route (POST, PATCH, POST .../disable, .../enable, .../password, DELETE). Verifies the HMAC header the same way [services/auth-gateway/src/middlewares/hmac.ts](services/auth-gateway/src/middlewares/hmac.ts) does (60s skew, raw body bytes). Per-sub idempotency: same `(sub, sha256(body))` → 200 replay; different body for the same sub → 409. Rewrites `AUTH_GATEWAY_URL` and `INTERNAL_ADMIN_HMAC_SECRET` on start, restores on stop. Uses Node's built-in `http.createServer` — no express dep. |
| [auth-gateway.http.failure.ts](services/identity-core/tests/mocks/auth-gateway.http.failure.ts) | Two modes: `'unavailable'` returns 503 with `{error:'unavailable'}`; `'connection-reset'` calls `req.socket.destroy()` to reproduce the `ECONNRESET → AuthGatewayUnavailable` path. No HMAC verification by design — the failure happens before the body is even read. |
| [index.ts](services/identity-core/tests/mocks/index.ts) | Re-exports every `start*` factory + the shared types. |

## Tests added / renamed / deleted

The post-bootstrap spec names exact files. Mapping Phase 2 tests onto
the spec names:

### Unit (`tests/unit/`)

| spec name | action | source |
|---|---|---|
| `idempotency.test.ts` | KEEP | Phase 2 |
| `version-guard.test.ts` | NEW — pure unit test of `syncTenant`'s projection version stamping via the `_grpc-engine` mock. Drives v0/v1/v0 and asserts the wire payload `version` matches caller intent in order, and that `longs: Number` keeps it numeric. | — |
| `hmac-signer.test.ts` | RENAME from `tests/unit/clients/auth-gateway-client.test.ts`. Stripped the env preamble (it forced `process.env.NODE_ENV = 'test'` etc), pinned the secret locally with `setEnvForTest`, and the byte-equality of the HMAC header is what's asserted. | Phase 2 |
| `state-machine.test.ts` | NEW — provisioning_status FSM coverage for `User` model: `pending → provisioned`, `pending → failed → provisioned` (heal path), idempotent re-provision, default state. Doesn't touch the worker, the DB, or the gRPC layer; pure logic against the model. | — |
| `services/buyer.service.test.ts` | NEW — happy path (`kind='buyer'` flows through to auth-gateway), `AuthGatewayUnavailable` failure marks `provisioning_status='failed'` + files a ticket, idempotent replay short-circuits Phase B, pure-update path skips auth-gateway entirely. | — |
| `services/membership.service.test.ts` | NEW — `addMembership` happy + replay; `revokeMembership` with sole-membership triggers `adminDisable`; `revokeMembership` with multi-membership does NOT call auth-gateway. | — |

### Integration (`tests/integration/`)

| spec name | action | source |
|---|---|---|
| `create-tenant-happy.integration.test.ts` | RENAME from `tenant-flow.test.ts`. Switched to the 4 success gRPC mocks + auth-gateway HTTP success mock. Asserts: tenant flips `pending → active`, all 4 `tenant_sync_jobs` rows for v0 are `succeeded`, each receiver has exactly one `SyncTenant` call, **auth-gateway is NOT touched** (CreateTenant alone doesn't provision a credential). | Phase 2 |
| `create-tenant-support-fails.integration.test.ts` | NEW — support-core in failure mode. Asserts: row commits, `tenant_sync_jobs` for support-core is `retryable`, downstream chain stays untouched, tenant `status='pending'`. Then swaps to success behavior, re-runs the worker, asserts all 4 succeeded + tenant `active`. | — |
| `invite-staff-auth-fails.integration.test.ts` | NEW — auth-gateway in failure mode. Asserts: user row commits with `provisioning_status='failed'`, error message matches, support ticket filed via stub deps spy, no rollback. Swaps to success mock and asserts the reconciler heal path flips it to `provisioned`. | — |
| `idempotent-replay.integration.test.ts` | NEW — handler-level idempotency. Two `CreateTenant` calls with the same key. Asserts second response has `replayed=true`, no second call observed by any receiver mock, no second insert in `tenant_sync_jobs` (4 rows total, not 8). | — |
| `rls-isolation.integration.test.ts` | NEW (replaces broken `unit/db/session.test.ts`). Two tenants seeded; users inserted via `withTenantTxn`; under tenant A's context only A's user is visible, under B's context only B's, with no `app.tenant_id` GUC zero rows. Uses `users` (tenant-scoped table), NOT `tenants` (vendor-style — Phase 2's bug). | — |
| `sync-version-guard.integration.test.ts` | NEW — createTenant @ v=0, then updateTenant → v=1, then drive the v=0 worker pass. The worker reads the live row inside the txn and sees `version=1 > job.tenant_version=0`; takes the no-op succeed branch and does NOT call any receiver (asserted: support call count unchanged for v=0, all 4 v=0 rows succeeded). Then drives the v=1 pass and asserts the support-core wire payload carries `version=1`. | — |

### Deleted

| file | reason |
|---|---|
| `tests/unit/db/session.test.ts` | Asserted RLS scoping by SELECTing `tenants`, but `tenants` is a vendor-style table (no `tenant_id` column → `nucleus_services` sees ALL rows regardless of `app.tenant_id`). The corrected version lives at `tests/integration/rls-isolation.integration.test.ts`. |
| `tests/integration/tenant-flow.test.ts` | Renamed → `create-tenant-happy.integration.test.ts`. |
| `tests/unit/clients/auth-gateway-client.test.ts` | Renamed → `tests/unit/hmac-signer.test.ts`. |

## Reconciler `users.failed` sweep

[src/workers/reconciler.ts](services/identity-core/src/workers/reconciler.ts)
gained a third sweep alongside the existing stuck-job re-enqueue and
the heartbeat. Every tick, walks the latest `users` and `buyers` rows
where `provisioning_status='failed' AND updated_at >= now() - 1h` and
re-runs Phase B via:

- `userSvc.reprovisionFailedUser(userId)` — added to
  [src/services/user.service.ts](services/identity-core/src/services/user.service.ts).
  Calls `authGateway.adminCreateUser` with a fresh temp password. On
  success or `AuthGatewayError(409)` (credential already exists from a
  prior partial attempt), flips the row to `provisioned`. Other errors
  leave the row in `failed` for the next tick.
- `buyerSvc.reprovisionFailedBuyer(buyerId)` — same shape in
  [src/services/buyer.service.ts](services/identity-core/src/services/buyer.service.ts).

Required by the e2e scenario `provisioning-failure-recovery.test.ts`,
which pauses auth-gateway via Docker, makes the call, then resumes
auth-gateway and asserts the reconciler heals the row. Also load-bearing
for the integration test `invite-staff-auth-fails.integration.test.ts`.

The reconciler now returns `{ requeued, healed }` for tests that want
to assert progress.

## Verification — what's green

| check | command | result |
|---|---|---|
| typecheck | `cd services/identity-core && npx tsc --noEmit` | silent |
| unit + integration | `cd services/identity-core && npm test` | **14 suites passed, 32 tests passed**, no skips |
| container build | `docker compose up -d --build identity-core` | Up |
| container state | `docker compose ps identity-core` | `State=Up`, ports 3003 + 50053 published |
| gRPC reflection | `grpcurl -import-path proto -proto identity.proto -plaintext localhost:50053 list` | `turnstyle.identity.v1.IdentityService` |
| sql connectivity | `PGPASSWORD=nucleus_owner_dev psql -h localhost -p 55432 -U nucleus_owner -d identity_core -c 'select 1'` | OK (note: host port is `55432`, not the in-network `5432` — see Known Gaps) |

## Known gaps (deferred to a separate pass)

### G1 — identity-core has no HTTP REST surface

[src/index.ts:11](services/identity-core/src/index.ts#L11) explicitly
states "REST/Express surface is intentionally not wired — gRPC is the
primary boundary for identity-core." The post-bootstrap e2e suite at
[tests/e2e/scenarios/](tests/e2e/scenarios/) calls these HTTP routes
that don't exist:

- `POST  http://localhost:3003/v1/tenants` (CreateTenant)
- `POST  http://localhost:3003/v1/tenants/:tenantId/staff` (InviteStaff)
- `POST  http://localhost:3003/v1/buyers` (CreateBuyer)
- `GET   http://localhost:3003/v1/me` (current user)

Failure mode (verified): all return `read ECONNRESET` because the
container exposes port 3003 but only `grpc.Server` is `bind`-ed
(`0.0.0.0:50053`). Nothing accepts a TCP connection on 3003.

Affected scenarios — all fail at the HTTP boundary, before any of the
identity-core logic these tests are trying to exercise:

- `tenant-bootstrap.test.ts`
- `tenant-bootstrap-failure.test.ts` (also blocked by G2 below)
- `auth-seam-buyer.test.ts`
- `auth-seam-staff.test.ts`
- `cross-kind-login-refused.test.ts`
- `provisioning-failure-recovery.test.ts` (also blocked by G2 below)
- `rls-isolation.test.ts`

Out of scope for the post-bootstrap pass: adding a parallel express
surface that mirrors every gRPC handler is a feature, not a fix. The
gRPC surface is the contract (per the spec at
[docs/prompts/post-bootstrap/02-identity-core.md](docs/prompts/post-bootstrap/02-identity-core.md)),
and the integration tests cover the same logic the e2e tests would
exercise (`create-tenant-happy.integration.test.ts`,
`invite-staff-auth-fails.integration.test.ts`,
`idempotent-replay.integration.test.ts`, and
`rls-isolation.integration.test.ts` all pass against the real DB).

Recommended next pass: add a thin
[src/api/](services/identity-core/src/api/) layer with an express
server that wraps the existing service-layer functions. Extract
`temp_password` from `userSvc.createUser` so the HTTP layer can return
it for the staff-invite e2e flow (gRPC would not). Bearer-token
verification can lean on auth-gateway's JWKS endpoint via `aws-jwt-verify`.
The whole shim is ~400 lines and fits in one focused PR.

### G2 — auth-gateway container is `Restarting` in the cold-boot path

Two upstream issues block the auth-related e2e scenarios independent
of identity-core:

1. `relation "jwks_keys" does not exist` — auth-gateway hasn't run its
   migrations on container start. The compose setup runs migrations
   only via the explicit `make db-migrate-all` target, but the
   identity-core runtime container also depends on auth-gateway being
   responsive at runtime (HMAC `/_internal/admin/users*` calls).
2. `error:0680008E:asn1 encoding routines::not enough data` — once the
   migration story is fixed, the next failure is the JWT private key
   in `.env` being a placeholder PEM. The
   [auth-gateway post-bootstrap changelog](docs/context/changelog/2026-04-08-auth-gateway-postbootstrap.md)'s
   "F1" describes a dev-fallback fix for this; whether `.env.example`
   has been re-synced with the working dev keypair is a coordination
   issue across PRs.

These are not identity-core's bugs to fix, but they amplify the
"e2e scenarios fail" picture. Once auth-gateway boots cleanly AND
identity-core grows an HTTP surface, the seven scenarios should be
re-run end-to-end.

### G3 — `eslint.config.js` does not exist

`npm run lint` fails immediately:

    Could not find config file.

This is pre-existing repo infra — Phase 2 didn't ship an
`eslint.config.js`, only the `package.json` script. Out of scope for
the post-bootstrap pass; flagging it so the next infra pass picks it
up. `tsc --noEmit` is the de-facto lint gate until then.

### G4 — host postgres port is `55432`, not `5432`

[backend/.env](backend/.env) ships `POSTGRES_HOST_PORT=55432` to avoid
collision with operator-laptop Postgres installs. The e2e helper at
[tests/e2e/helpers/endpoints.ts:42](tests/e2e/helpers/endpoints.ts#L42)
defaults to 5432 unless `E2E_PG_PORT` is set. Documented here so the
next person to run `make test-e2e` knows to export
`E2E_PG_PORT=55432` (or set it in their shell), and so a future infra
pass can teach the helper to read `POSTGRES_HOST_PORT` from the same
`.env` the compose stack uses.

## Files modified

| file | change |
|---|---|
| [services/identity-core/tsconfig.json](services/identity-core/tsconfig.json) | +1 line: `useDefineForClassFields: false` |
| [services/identity-core/package.json](services/identity-core/package.json) | build script invokes `tsc-alias`, drops `cp -r src/proto dist/proto`; `tsc-alias` and `@types/pg` added as devDeps |
| [services/identity-core/infra/docker/Dockerfile](services/identity-core/infra/docker/Dockerfile) | runtime stage copies `/app/proto` from build stage |
| [services/identity-core/src/services/deps.ts](services/identity-core/src/services/deps.ts) | adds `Enqueuer` interface + `enqueue` member to `Deps`; default impl lazy-`require`s `@/workers/queue` |
| [services/identity-core/src/services/tenant.service.ts](services/identity-core/src/services/tenant.service.ts) | swaps `enqueueTenantProvisioning` import → `getDeps().enqueue.tenantProvisioning` (3 sites) |
| [services/identity-core/src/services/user.service.ts](services/identity-core/src/services/user.service.ts) | same swap; adds `reprovisionFailedUser` for the reconciler sweep |
| [services/identity-core/src/services/buyer.service.ts](services/identity-core/src/services/buyer.service.ts) | same swap; adds `reprovisionFailedBuyer` |
| [services/identity-core/src/services/membership.service.ts](services/identity-core/src/services/membership.service.ts) | same swap (2 sites) |
| [services/identity-core/src/workers/queue.ts](services/identity-core/src/workers/queue.ts) | queue names use `.` instead of `:` (BullMQ key separator) |
| [services/identity-core/src/workers/reconciler.ts](services/identity-core/src/workers/reconciler.ts) | adds `users`/`buyers` failed sweep that re-runs Phase B |
| [services/identity-core/src/grpc/clients/sync.client.ts](services/identity-core/src/grpc/clients/sync.client.ts) | per-call env lookup; URL-keyed cache |
| [services/identity-core/src/clients/auth-gateway-client.ts](services/identity-core/src/clients/auth-gateway-client.ts) | lazy env reads via getters |
| [services/identity-core/jest.setup.ts](services/identity-core/jest.setup.ts) | sets `DB_USERNAME=nucleus_services` env at top |
| [services/identity-core/tests/helpers/db.ts](services/identity-core/tests/helpers/db.ts) | rewritten: side-channel owner pool, `ensureRoleGrants()`, `dbAvailable()` soft probe |
| [infra/postgres/init/01-roles.sql](infra/postgres/init/01-roles.sql) | `GRANT nucleus_owner TO nucleus_services` so `withOwnerTxn` works |

## Files created

- 11× under [services/identity-core/tests/mocks/](services/identity-core/tests/mocks/) (see "Mock counterparties shipped")
- [services/identity-core/tests/unit/version-guard.test.ts](services/identity-core/tests/unit/version-guard.test.ts)
- [services/identity-core/tests/unit/state-machine.test.ts](services/identity-core/tests/unit/state-machine.test.ts)
- [services/identity-core/tests/unit/services/buyer.service.test.ts](services/identity-core/tests/unit/services/buyer.service.test.ts)
- [services/identity-core/tests/unit/services/membership.service.test.ts](services/identity-core/tests/unit/services/membership.service.test.ts)
- [services/identity-core/tests/integration/create-tenant-happy.integration.test.ts](services/identity-core/tests/integration/create-tenant-happy.integration.test.ts)
- [services/identity-core/tests/integration/create-tenant-support-fails.integration.test.ts](services/identity-core/tests/integration/create-tenant-support-fails.integration.test.ts)
- [services/identity-core/tests/integration/invite-staff-auth-fails.integration.test.ts](services/identity-core/tests/integration/invite-staff-auth-fails.integration.test.ts)
- [services/identity-core/tests/integration/idempotent-replay.integration.test.ts](services/identity-core/tests/integration/idempotent-replay.integration.test.ts)
- [services/identity-core/tests/integration/rls-isolation.integration.test.ts](services/identity-core/tests/integration/rls-isolation.integration.test.ts)
- [services/identity-core/tests/integration/sync-version-guard.integration.test.ts](services/identity-core/tests/integration/sync-version-guard.integration.test.ts)
- [services/identity-core/tests/unit/hmac-signer.test.ts](services/identity-core/tests/unit/hmac-signer.test.ts) (renamed)

## Files deleted

- `services/identity-core/tests/unit/db/session.test.ts`
- `services/identity-core/tests/integration/tenant-flow.test.ts`
- `services/identity-core/tests/unit/clients/auth-gateway-client.test.ts`
