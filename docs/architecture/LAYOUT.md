# Per-Service Layout

This document describes the on-disk layout of every service in the Turnstyle
backend. It is the companion to [STACKS.md](./STACKS.md): stacks describe *what
runs*, layout describes *where things live*.

## Guiding principle

**Each stack mirrors the native convention of the real-world codebase it was
lifted from.** We deliberately do not force cross-stack layout parity, because
the senior-round "read across services" exercise becomes *more* interesting
when a candidate has to notice and explain the divergence.

Three reference codebases inform the three stacks:

| Stack | Reference | Why |
|---|---|---|
| Bun + Hono + Drizzle | Internal Bun services using phased `infra/postgres/` SQL + Drizzle migrator | Captures the pre/post-migrate RLS bootstrap pattern honestly |
| Node + Express + Sequelize | `Hr_employee_service` | The external team's Sequelize layout is the canonical shape for this stack |
| Python + FastAPI + SQLAlchemy | `nucleus-cloud-nat-bindings` (`binding_worker` shape) | Single-service distillation of a multi-app layout |

Where I've improved on the reference, the improvement is called out explicitly
in this doc. All other divergences from the reference are bugs, not features.

---

## Bun services (box-office, support-core, payment-gateway)

```
services/<svc>/
  infra/
    docker/
      Dockerfile
      Dockerfile.test
      docker-compose.test.yml
      init-db/
        00-create-users.sql
    postgres/
      001-create-users/
        create-users.sql
      002-<svc>-schema-core/
        0000_create_<svc>_schema.sql
        0001_create_core_<svc>.sql
      003-drizzle/
        0000_<drizzle_name>.sql
        0001_<drizzle_name>.sql
        ...
        meta/
          _journal.json
          0000_snapshot.json
          ...
      004-helpers-and-grants/
        0002_create_rls_helpers.sql
        0003_grant_permissions.sql
      seed/
        seed.sql
  proto/
    common/
    client/
    server/
  src/
    index.ts                  # entrypoint
    config/
      env.ts                  # typed env loader, exported as @env
    db/
      index.ts                # drizzle client
      schema/                 # Drizzle table defs
      queries/                # query functions, one file per aggregate
      setup/
        setup.ts              # pre-migrate: runs 002 raw SQL
        migrate-first.ts      # drizzle migration 0000 only + admin seed window
        migrate.ts            # drizzle migrations 0001..N
        setup-post.ts         # post-migrate: runs 004 raw SQL
        seed.ts               # runs infra/postgres/seed/seed.sql
    grpc/
      generated/              # ts-proto output
      clients/                # thin wrappers around .client stubs
      service/                # this svc's .server implementations
      interceptors/           # auth, request-context, error mapping
      utils/
    http/
      routes/
      middleware/
    workers/                  # BullMQ workers, flat
      sync/                   # state-sync push workers (subfolder for clarity)
    lib/
      auth/
      audit/
      logging/
      utils/
      models/
    sagas/                    # box-office only: order saga orchestrator
  tests/
    unit/
    integration/
    grpc/
    api/
    scenario/                 # box-office only
    helpers/
    testIdentityCore/         # per-remote-client integration tests
    testFulfillmentCore/
    ...
  package.json
  tsconfig.json
  README.md
```

### Notes

- **`src/` exists** (unlike `provisioning/server/` which is flat under
  `server/`). This is a deliberate fix — it keeps application code separate
  from service-level metadata (`package.json`, `infra/`, `tests/`).
- **`http/routes/` not `lib/routes/`.** Routes are a transport concern,
  parallel to `grpc/service/`. `lib/` is reserved for cross-cutting utilities.
- **`workers/sync/` subfolder.** State-sync pushers are BullMQ workers, so
  they live in `workers/`. They get a subfolder because the sync pathway is
  load-bearing and worth grouping. Sync *receivers* are just gRPC methods and
  live in `grpc/service/` with everything else.
- **`sagas/` at `src/` top level.** box-office only. The order saga is the
  single most important piece of code in the repo for the senior round —
  surfacing it at the top of `src/` makes it findable in ten seconds.
- **No `grpc/models/`.** Provisioning has one; in Turnstyle gRPC messages come
  from `grpc/generated/` and domain types live in `db/schema/`. A third source
  of truth would be a bug.

### Testing

Bun services run `bun:test`. HTTP handlers are tested via Hono's
`app.request()`. Directory conventions match provisioning's `server/tests/`
split: `unit/`, `integration/`, `grpc/`, `api/`, `helpers/`, plus
`test<RemoteService>/` dirs for integration tests of this service's client
wrappers against the actual remote.

`scenario/` exists only in box-office and contains multi-step saga runs.

---

## Node services (identity-core, fulfillment-core, auth-gateway)

Mirrors `Hr_employee_service` layout. Where Drizzle services have phased
`infra/postgres/`, Node services use `sequelize-cli`'s native layout with
migrations and seeders under `src/`.

```
services/<svc>/
  infra/
    docker/
      Dockerfile
      docker-compose.yaml
  proto/
    common/
    client/
    server/
  src/
    index.ts
    config/
    migrations/               # sequelize-cli migrations
      YYYYMMDDHHMMSS-<name>.js
      ...
      YYYYMMDDHHMMSS-add-rls-functions-and-policies.js
    seeders/                  # sequelize-cli seeders
      YYYYMMDDHHMMSS-<name>.js
    models/                   # Sequelize models
    db/
      index.ts                # sequelize instance
      queries/                # query functions, one file per aggregate
    scripts/
      create-nucleus-owner-role.js  # runs before db:migrate
      list-policies.js              # db:check-rls
    grpc/
      generated/
      clients/
      service/
      interceptors/
      utils/
    routes/                   # Express routers (matches HR service convention)
    middlewares/              # note the plural — HR service uses this spelling
    services/                 # domain services (HR service convention)
    controllers/              # Express controllers (HR service convention)
    utils/
    sagas/                    # fulfillment-core does not have sagas; identity-core
                              # has the tenant provisioning orchestrator
  tests/
    unit/
    integration/
    grpc/
    api/
    helpers/
    testBoxOffice/
    ...
  .sequelizerc                # points sequelize-cli at src/migrations etc
  config.yml                  # HR service has this; we'll mirror for parity
  jest.config.js
  jest.setup.ts
  nodemon.json
  package.json
  tsconfig.json
  README.md
```

### Notes

- **Layout is HR-service-native**, not an invention. `middlewares` (plural),
  `controllers/`, `services/`, `routes/` all match `Hr_employee_service/src/`.
- **Migrations at `src/migrations/`, not `infra/postgres/003-sequelize/`.**
  I argued for the latter for cross-stack parity; we decided to follow the
  existing pattern instead. Candidates reading both stacks will see this
  divergence and that's fine.
- **`src/scripts/create-nucleus-owner-role.js`** is a direct port of the HR
  service script. It runs *before* `sequelize-cli db:migrate` because the
  `nucleus_owner` role must exist before any migration can reference it in
  a policy.
- **RLS setup lives in a migration**, not in a separate phase. On the HR
  service it's `20240522000000-add-rls-functions-and-policies.js`. Turnstyle
  services copy this pattern.
- **The admin-tenant seed lives in a migration**, not a seeder. Reason:
  `sequelize-cli db:seed:all` runs *after* all migrations, and later
  migrations that create tables with RLS policies referencing the admin
  tenant need the seed to have already happened. Putting the seed inside a
  migration lets us control ordering precisely.
- **No `infra/postgres/` phase directories.** `infra/` on Node services
  contains only Docker artifacts.

### Testing

Node services run `jest` with `jest.setup.ts` and `jest.config.js` at the
service root, matching the HR service. HTTP handlers are tested via
`supertest`. gRPC handlers are tested against an in-process gRPC server.
Same `tests/` subdirectory conventions as the Bun side.

---

## Python service (scanner-ingest)

Mirrors `nucleus-cloud-nat-bindings/apps/binding_worker/` distilled down to a
single service (no outer `apps/<name>/` nesting).

```
services/scanner-ingest/
  infra/
    docker/
      Dockerfile
    postgres/
      001-create-users/
        create-users.sql
      002-scanner-schema-core/
        0000_create_scanner_schema.sql
        0001_create_core_scanner.sql
      003-alembic/
        env.py
        script.py.mako
        versions/
          <rev>_<name>.py
          ...
      004-helpers-and-grants/
        0002_create_rls_helpers.sql
        0003_grant_permissions.sql
      seed/
        seed.sql
  proto/
    common/
    client/
  app/
    __init__.py
    main.py                 # FastAPI + gRPC server entry
    config.py
    sql/
      __init__.py
      base.py               # SQLAlchemy declarative base
      engine.py             # async engine, session factory
      schema.py             # SQLAlchemy models (renamed from models.py for cross-stack vocab parity)
      queries.py            # async query functions (renamed from repo.py)
    grpc/
      generated/
      clients/              # fulfillment client
      service/              # sync receiver
    http/
      routes/
    workers/                # background tasks (sparse)
    lib/
      auth/
      logging/
      utils/
  tests/
    unit/
    integration/
    grpc/
  alembic.ini               # points at infra/postgres/003-alembic
  pyproject.toml
  README.md
```

### Notes

- **`app/` not `src/`.** Python/FastAPI convention. Forcing `src/` here would
  look wrong to a Python reviewer and is not worth the cross-stack cosmetic
  consistency.
- **Alembic lives under `infra/postgres/003-alembic/`**, with `alembic.ini`
  at service root pointing `script_location = infra/postgres/003-alembic`.
  This is a targeted improvement over the nat-bindings layout, which keeps
  alembic colocated with app code. Hoisting it means *every language's
  migrations live under `<svc>/infra/postgres/`*, preserving the phase mental
  model for at least the Drizzle and Python sides.
- **Phases 001 / 002 / 004 are raw SQL**, same as Drizzle services, for the
  same reason: RLS helpers and role creation must happen outside the ORM's
  migrator.
- **`sql/schema.py` and `sql/queries.py`** are renamed from nat-bindings'
  `models.py` / `repo.py` to match Bun-side vocabulary. This is the one
  place cross-stack parity wins because the vocabulary is cheap to change.

### Testing

scanner-ingest runs `pytest` with `httpx` for HTTP handlers. gRPC handlers
tested against an in-process grpc server.

---

## Shared-nothing principle

There is **no `packages/common/` at the repo root** and no shared TS or
Python package across services. Every service reimplements its own:

- idempotency key helpers
- error-code mapping
- request-context extraction
- JWT validation wrappers

This is deliberate for an interview repo: cross-service dependencies make the
blast radius of candidate changes unpredictable. The small amount of
duplication is worth it for service isolation.

If a given round requires the candidate to *refactor* shared code, we'd want
that refactor to happen in front of the interviewer — creating the shared
package themselves — not as a pre-existing structure they're handed.

---

## Summary table

| Concern | Bun (Drizzle) | Node (Sequelize) | Python (SQLAlchemy) |
|---|---|---|---|
| App code root | `src/` | `src/` | `app/` |
| Migrations location | `infra/postgres/003-drizzle/` | `src/migrations/` | `infra/postgres/003-alembic/` |
| RLS setup | `infra/postgres/004-*` raw SQL | migration file inside `src/migrations/` | `infra/postgres/004-*` raw SQL |
| Role creation | `infra/postgres/001-create-users/` | `src/scripts/create-nucleus-owner-role.js` | `infra/postgres/001-create-users/` |
| Admin-tenant seed | Between migration 0000 and 0001+ (`migrate-first.ts` window) | Inside a migration file | Inside an alembic revision |
| Test runner | `bun:test` | `jest` | `pytest` |
| HTTP test harness | Hono `app.request()` | `supertest` | `httpx` |
| ORM models dir | `src/db/schema/` | `src/models/` | `app/sql/schema.py` |
| Queries dir | `src/db/queries/` | `src/db/queries/` | `app/sql/queries.py` |

See [DB_SETUP.md](./DB_SETUP.md) for the phase model and script catalogs, and
[RLS.md](./RLS.md) for the three-role model and per-request session context.
