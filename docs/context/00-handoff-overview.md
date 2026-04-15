# Handoff: Turnstyle backend, schema layer → service layer

## Quick start for assessment candidates

1. `make up` — boots Postgres + Redis.
2. `make db-migrate-all` — runs all migrations.
3. `make seed` — deterministic dev data.
4. `make dev` — starts all 7 services.
5. `make test-e2e` — runs the full e2e suite.

Key files to read first:
- `docs/architecture/OVERVIEW.md` — system diagram
- `docs/architecture/ORDER_SAGA.md` — the order lifecycle
- `docs/architecture/STATE_SYNC.md` — tenant provisioning chain
- `docs/architecture/JWT_CONTRACT.md` — auth contract
- `docs/architecture/IDEMPOTENCY.md` — idempotency patterns

The codebase has 7 services. For the reschedule event flow, you will
primarily work in box-office (order + event management) and
fulfillment-core (holds + tickets). Start there.

This is a handoff doc set from the schema-design pass (April 2026) to
whoever is implementing the actual service logic. The whole repo is a
**fictional interview codebase for Nucleus Cloud hiring** — Abhi is
building it solo to hand to candidates. It must look like a real
multi-service SaaS that's been worked on for a year. There is no
production deployment.

## What's done
- Proto contracts: see `proto/` per service. Locked in earlier passes.
- DB schema for **all 7 services**:
  - **box-office, support-core, payment-gateway** — Drizzle ORM 0.45+
    with inline `pgPolicy()` for RLS, drizzle-kit 0.30+ generates SQL
    migrations under `infra/postgres/003-drizzle/`. Already generated.
  - **identity-core, fulfillment-core** — Sequelize 6 +
    sequelize-typescript 2.1.6 with decorators. Per-table sequelize-cli
    migrations under `src/migrations/` calling shared helpers in
    `src/lib/rls.js`. `npm install` already run for both.
  - **auth-gateway** — Sequelize 6 + sequelize-typescript /
    sequelize-cli, against a private Postgres database (`auth_gateway`).
    No RLS, no `tenant_id` columns. The vendor boundary lives at the
    DB + role layer (separate database, separate `auth_gateway_owner` /
    `auth_gateway_app` roles, boot-time `current_database()` guardrail),
    not at the ORM layer. Earlier revisions used hand-written DDL +
    bare `pg`; that divergence stopped paying for itself once the
    boundary was clearly anchored at the database.
  - **scanner-ingest** — SQLAlchemy 2.x typed models in
    `app/sql/schema.py`, single alembic revision in
    `infra/postgres/003-alembic/versions/20260408_0001_initial_schema.py`,
    RLS helpers in `app/sql/rls.py`.

## What's NOT done (the work you're picking up)
1. **Service implementations.** Every service has stub handlers. You're
   wiring schema → repository → service → gRPC/REST handler.
2. **The order saga in box-office.** This is the centerpiece of round 1
   and round 2. See `02-order-saga.md`.
3. **Tenant provisioning chain in identity-core.** See `03-state-sync.md`.
4. **Idempotency middleware** for every mutating gRPC method. The
   `idempotency_keys` table exists in fulfillment-core and scanner-ingest;
   the middleware that reads/writes it is not built.
5. **gRPC client wiring** between services. Each service has its own
   `proto/{client,server,common}` directories — deliberate duplication
   so each service could be extracted to its own repo.
6. **Workers/jobs**: BullMQ queues for the saga steps and the tenant
   sync chain. Wired in box-office and identity-core respectively.
7. **JWT validation middleware** across all services using
   `aws-jwt-verify` pointed at auth-gateway's JWKS endpoint. Tokens are
   byte-compatible with Cognito.
8. **The seeded round-3 PR**: a ~150-line PR against fulfillment-core
   adding "resend ticket email" with the bugs listed in the project
   memory. Don't write this until everything else compiles.

## Read these next
- `01-schema-conventions.md` — naming, RLS template, what every table
  must look like, gotchas across the three ORMs.
- `02-order-saga.md` — the box-office order saga states, the
  fulfillment-core RPCs it calls, the compensating actions, and the
  reserved-vs-GA branch.
- `03-state-sync.md` — identity-core's push chain to the four
  downstream services, the bootstrap fallback through support-core,
  and the pull-based reconciliation safety net.
- `04-rls-and-roles.md` — the three Postgres roles, the three policies
  per tenant table, the auth.* helper functions, and how to set the
  session role from each service.
- `05-auth-identity-seam.md` — how identity-core provisions credential
  rows in auth-gateway. Locks the dependency direction
  (identity-core → auth-gateway only), the HMAC contract, the
  rollback rule, and the cross-kind login refusal.

## Workspace
- Repo root: `/sessions/sleepy-loving-mccarthy/mnt/backend`
- All 7 services live under `services/`.
- Root `infra/postgres/init/` is the central bootstrap mounted into
  the postgres container at first boot. It creates all platform
  roles (cluster-wide), all 7 databases, and the `auth` schema +
  helper functions in the six platform DBs (NOT in `auth_gateway`).
  See `04-rls-and-roles.md` and `backend/infra/postgres/init/`.
- ✅ Full root `docker-compose.yml`, root `Makefile`, root
  `.env.example`, top-level `tests/e2e/` suite (15 scenarios), and
  CI workflow at `.github/workflows/ci.yml`. Bootstrapped on
  2026-04-08 — see the changelog under `docs/context/changelog/`.

## Style
- Abhi's voice in comments: terse, opinionated, "this is the round-1
  candidate trap" / "do not touch this from box-office" / "we don't
  trust the caller". Keep that voice. Don't sand it off.
- The codebase should *look* lived-in: TODO comments, the occasional
  `// TODO(abhi): rename this once we kill the old path`, etc.
- Every non-trivial decision should have a *why* in a comment, not just
  a *what*.
