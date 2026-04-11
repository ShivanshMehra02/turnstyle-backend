# Agent prompt — bootstrap + combined spin-up + test pipeline

**Read `docs/prompts/00-shared-preamble.md` first. This prompt is
DIFFERENT from the per-service prompts: you are the only agent who
gets to touch the repo root, `docker-compose.yml`, `infra/postgres/`,
the root `Makefile`, the root `.env.example`, and `docs/architecture/`.
Run AFTER the per-service agents have at least produced compiling
code — your pipeline has to actually run their tests.**

Your job is to make `git clone && make up && make test-all` work from
a cold clone. Right now, nothing spins up, there is no compose file,
there is no root infra directory, there is no root env file, there
is no way to run cross-service integration tests. Fix all of that.

## Read these

1. The shared preamble.
2. Every `docs/context/*.md` file.
3. Every per-service `README.md`.
4. The per-service `package.json` / `pyproject.toml` to see what
   each service expects from its environment (connection strings,
   HMAC secrets, JWT keys, BullMQ/Redis URLs, gRPC ports, HTTP
   ports).

## What to build

### 1. Single Postgres container, many databases

Use ONE Postgres 16 container via the root `docker-compose.yml`. On
first boot it creates every database the platform needs in a single
init script under `infra/postgres/init/`:

- `identity_core`
- `box_office`
- `support_core`
- `fulfillment_core`
- `payment_gateway`
- `scanner_ingest`
- `auth_gateway`  ← the vendor-boundary database

The init script runs as the Postgres superuser and creates each
database, the `auth` schema inside each of the six platform
databases (NOT inside `auth_gateway`), the three platform roles
(`nucleus_owner`, `nucleus_services`, `authenticated`), and the two
auth-gateway-specific roles (`auth_gateway_owner`, `auth_gateway_app`).

Role rules:
- `nucleus_owner` exists in every platform DB, owns every table
  created by migrations.
- `nucleus_services` and `authenticated` exist in every platform DB,
  with the grants documented in `04-rls-and-roles.md`.
- `auth_gateway_owner` and `auth_gateway_app` exist ONLY in the
  `auth_gateway` database. Not in any other.
- The three platform roles do NOT exist in the `auth_gateway`
  database. If the auth-gateway service accidentally points at
  another DB, it should fail loudly — the `db-guard.ts` boot check
  is the belt-and-braces for this.

Put the role DDL in `infra/postgres/init/01-roles.sql`, the database
DDL in `infra/postgres/init/02-databases.sql`, the per-database
bootstrap (the `auth` schema and the `auth.get_tenant_id` /
`auth.get_user_id` / `auth.user_tenant_ids` helper functions) in
`infra/postgres/init/03-schema-core.sql`. The last script runs
across every platform database via a small `psql` loop at the top
of the script.

### 2. `infra/postgres/init/03-schema-core.sql`

Per `04-rls-and-roles.md`, define:

```sql
CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.get_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
  $$;

CREATE OR REPLACE FUNCTION auth.get_user_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
  $$;

-- user_tenant_ids reads the LOCAL memberships projection in each
-- database. Every platform DB has its own memberships table
-- populated by the state-sync chain. The function definition is
-- the same in every DB; the data behind it is the local projection.
CREATE OR REPLACE FUNCTION auth.user_tenant_ids(uuid) RETURNS SETOF uuid
  LANGUAGE sql STABLE AS $$
    SELECT tenant_id FROM memberships
    WHERE user_id = $1 AND revoked_at IS NULL
  $$;
```

Tricky part: each service's `memberships` table lives in that
service's own schema, and the schemas differ (identity-core's is
authoritative and richer; the projections are narrower). Accept
that `auth.user_tenant_ids` needs a minimal `{user_id, tenant_id,
revoked_at}` shape available in every DB, and that each service's
sync receiver writes to that shape. If a service doesn't need
memberships (e.g. payment-gateway), install a stub `memberships`
view with the same columns that returns zero rows.

### 3. Root `docker-compose.yml`

Services:
- `postgres` (Postgres 16) — the single database container.
  Volumes: `./infra/postgres/init:/docker-entrypoint-initdb.d:ro`.
  Exposes 5432 on localhost for dev.
- `redis` (Redis 7) — BullMQ backend, shared across TS services
  that need queues.
- `auth-gateway` — built from `services/auth-gateway/Dockerfile`,
  depends on `postgres`. Runs migrations on startup via an
  entrypoint that does `npm run db:migrate && npm start`.
- `identity-core` — same shape. Depends on `postgres`, `redis`,
  `auth-gateway`.
- `box-office` — same. Depends on `postgres`, `redis`,
  `fulfillment-core`, `payment-gateway`, `identity-core`.
- `fulfillment-core` — same. Depends on `postgres`, `identity-core`.
- `support-core` — same. Depends on `postgres`, `identity-core`.
  Note this is FIRST in the sync chain, so identity-core hard-depends
  on it being up before the chain can make progress.
- `payment-gateway` — same. Depends on `postgres`, `redis`.
- `scanner-ingest` — built from the Python Dockerfile. Depends on
  `postgres`, `fulfillment-core`, `identity-core`. Runs alembic
  upgrade on entrypoint.

Each service has its own `Dockerfile` that you may need to create
or update. Keep them thin: multi-stage for TS (builder → slim
runtime), uv/pip for Python.

Every service's environment variables come from the root
`.env.example`. Do NOT inline credentials in the compose file.

### 4. Root `.env.example`

Every variable every service needs. Grouped by service. Real-looking
dev defaults where applicable (never commit a real secret; the
`JWT_PRIVATE_KEY_PEM` can be a dev-only keypair with a big comment
saying so). Connection strings hardcoded to the compose service
names (e.g. `postgresql://identity_core_owner:dev@postgres:5432/identity_core`).
Include:

- Platform Postgres host, port, superuser creds
- One connection string per service (owner for migrations, app for
  runtime — two URLs per service)
- `REDIS_URL`
- `INTERNAL_ADMIN_HMAC_SECRET` (shared between identity-core and
  auth-gateway)
- `PAYMENT_GATEWAY_WEBHOOK_SECRET` (shared between payment-gateway
  and box-office)
- `JWT_PRIVATE_KEY_PEM`, `JWT_ISSUER`, `JWT_AUDIENCE`
- Ports for every HTTP and gRPC server

### 5. Root `Makefile`

Targets, all runnable from a cold clone:

- `make up` — `docker compose up -d postgres redis`, wait for
  health.
- `make db:bootstrap` — wait for Postgres, print a confirmation
  that the init scripts ran.
- `make db:migrate-all` — run `npm run db:migrate` inside every TS
  service container (or via `docker compose run --rm <service> npm
  run db:migrate`) and `alembic upgrade head` inside scanner-ingest.
- `make dev` — bring up every service. Reloads on file change via
  per-service dev scripts.
- `make test-unit` — run unit tests in every service in parallel.
  Collect results.
- `make test-integration` — bring up `postgres` + `redis`, run each
  service's integration suite in sequence against the running DB.
- `make test-e2e` — bring up the full stack, run the end-to-end
  scenario suite at `tests/e2e/` (see below).
- `make test-all` — `test-unit` + `test-integration` + `test-e2e`.
- `make down` — tear it all down, volumes removed.
- `make seed` — run `scripts/seed-dev.ts` which creates a
  deterministic set of fixtures: 1 tenant, 1 staff user, 1 venue,
  1 event with reserved + GA tiers, 2 buyers.

### 6. Top-level `tests/e2e/` directory

This is the cross-service end-to-end suite. One TS project with
its own `package.json` that runs against the compose stack. Tests:

- `e2e/tenant-bootstrap.test.ts` — CreateTenant via identity-core,
  assert the chain propagates to all 4 downstreams, assert tenant
  flips to `active`.
- `e2e/tenant-bootstrap-failure.test.ts` — force box-office's
  SyncTenant to fail (via a test-only env flag), assert
  TENANT_PROVISIONING_FAILURE ticket lands in support-core, assert
  reconciler recovers after the flag is cleared.
- `e2e/order-reserved-happy.test.ts` — full order: create draft,
  reserve reserved seats, pay (hit payment-gateway's hosted page
  with `succeed`), assert tickets issued, assert fulfillment seats
  are `issued`.
- `e2e/order-ga-happy.test.ts` — same for GA.
- `e2e/order-payment-failed.test.ts` — `fail` path, assert
  ReleaseHolds runs, assert seats/GA counters are restored.
- `e2e/order-crash-recovery.test.ts` — kill box-office
  mid-orchestration (via the docker API), restart, assert replay.
- `e2e/redemption.test.ts` — scan via scanner-ingest, assert
  fulfillment ticket status is `redeemed`.
- `e2e/double-scan.test.ts` — scan twice, assert exactly one
  redemption.
- `e2e/auth-seam-buyer.test.ts` — storefront buyer sign-up via
  identity-core, assert auth-gateway credential row created,
  sign in via auth-gateway, sign the buyer into box-office with
  that token, place an order.
- `e2e/auth-seam-staff.test.ts` — staff invite via identity-core,
  password reset via auth-gateway, staff sign-in, assert
  `cognito:groups` in the token, assert admin REST endpoints
  accept the token.
- `e2e/cross-kind-login-refused.test.ts` — buyer cannot sign in
  as staff, vice versa.
- `e2e/provisioning-failure-recovery.test.ts` — force auth-gateway
  unreachable, invite staff, assert `provisioning_status='failed'`,
  restore auth-gateway, run the reconciler, assert recovery.
- `e2e/webhook-retry.test.ts` — kill box-office's webhook receiver,
  trigger a webhook, assert payment-gateway retries with backoff,
  restore box-office, assert eventual delivery.
- `e2e/oversell-stress.test.ts` — 20 concurrent `POST /orders`
  against a 10-seat GA tier, assert exactly 10 succeed.
- `e2e/rls-isolation.test.ts` — two tenants, each tries to fetch
  the other's orders/tickets/tenants, assert 0 rows.

Every e2e test uses real HTTP and real gRPC against the compose
stack. No mocks, no fakes, no in-process shortcuts. If a test
cannot run because a service isn't ready, FAIL, don't skip.

### 7. CI (optional but recommended)

Single `.github/workflows/ci.yml` that runs `make test-all`. Even
if we never push to GitHub, having a committed CI config is a
signal of "lived-in repo". Use services: `postgres:18`, `redis:7`.

### 8. Documentation

Update:
- `backend/README.md` (create if missing) — one-page getting-
  started: clone, `make up`, `make db:migrate-all`, `make seed`,
  hit `http://localhost:3000`. Include the port table.
- `backend/docs/architecture/SETUP.md` — CANDIDATE setup doc (the
  interviewer-only `SETUP.md` referenced in the architecture
  docs is different and gitignored). The candidate setup doc
  covers what they need to know to run the repo locally. Do NOT
  spoil the round-1 answers — no mention of the sync-chain order
  reasoning, no mention of the round-3 seeded bugs.
- `backend/docs/context/00-handoff-overview.md` — flip the "no
  docker-compose" gap to "✅ full compose + Makefile + e2e suite".

### 9. Port table (commit it)

A clear table of every service's HTTP port, gRPC port, and
dependencies, committed as `backend/docs/architecture/PORTS.md`.

## Tests — REQUIRED

This prompt's "tests" ARE the e2e suite above. Additionally:

- `make test-all` on a fresh clone must exit 0.
- `make up && make db:bootstrap && make seed && curl
  http://localhost:<box-office-port>/health` returns 200 within
  60s.
- The e2e suite runs in under 10 minutes against a laptop-class
  machine. If it's slower, figure out which tests are dragging
  and document them.
- `make down && make up` repeatedly is safe — no stale state,
  no port conflicts, no corrupted volumes.

## Gotchas to avoid

- **Do not** put the auth-gateway database on a second Postgres
  container. It lives on the same cluster, different database.
  The vendor boundary is at the database+role level, not the
  cluster level.
- **Do not** create the `auth` schema in the `auth_gateway`
  database. Auth-gateway doesn't use the `auth.*` helpers and
  has no RLS. If you scatter them there by accident, the
  db-guard won't catch it — think carefully about which init
  script runs in which DB.
- **Do not** mix up migration roles and runtime roles in the
  connection strings. Two URLs per service. The migration URL
  is used by `npm run db:migrate`; the runtime URL is used by
  the app at boot. If the app boots with the migration URL it'll
  bypass RLS silently and every test will lie to you.
- **Do not** commit real secrets. `.env.example` is literal
  example values; real values live in a gitignored `.env` each
  developer creates.
- **Do not** try to boot all seven services in serial on `make
  up`. Postgres + Redis first (healthchecks), then let docker
  compose's `depends_on: condition: service_healthy` handle the
  rest.

## Done when

- `git clean -fdx && make up && make db:migrate-all && make seed
  && make test-all` on a cold clone exits 0.
- The e2e suite is listed in the changelog with pass/fail for
  each scenario.
- `docs/context/00-handoff-overview.md` reflects that the
  bootstrap is done.
- `backend/README.md` has a runnable getting-started that actually
  runs.
