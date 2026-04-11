# Database Setup

How each service brings its database up from empty to ready-to-serve. Two
different pipelines — one for Drizzle services, one for Sequelize services,
plus a Python variant for scanner-ingest — because each follows its stack's
native conventions (see [LAYOUT.md](./LAYOUT.md)).

All pipelines assume a **fresh database**. There is no rollback story. To
reset, drop the database and re-run. This matches the interview environment,
which wipes between candidates.

All pipelines converge on the same end state:

- Three postgres roles exist: `nucleus_owner`, `nucleus_services`, `authenticated`
- The `auth` schema exists with `get_user_id`/`set_user_id`/`get_tenant_id`/`set_tenant_id` helpers
- All service tables exist with RLS enabled and three policies each
- The admin tenant and admin user rows are seeded
- Transitive RLS helper functions exist and grants are in place
- Demo/fixture data is loaded

See [RLS.md](./RLS.md) for why the pipeline is structured this way.

---

## Bun services (box-office, support-core, payment-gateway)

Five scripts under `src/db/setup/`, run in order by `bun db:setup` in
`package.json`. Each script is ~40 lines and opens its own connection —
deliberately duplicated so that a candidate can open any single file and
understand one phase without reading the others.

### Phase layout on disk

```
infra/postgres/
  001-create-users/          # phase 1: roles
    create-users.sql
  002-<svc>-schema-core/     # phase 2: auth schema + helpers (pre-migrate)
    0000_create_<svc>_schema.sql
    0001_create_core_<svc>.sql
  003-drizzle/               # phase 3: drizzle migrations
    0000_<name>.sql
    0001_<name>.sql
    ...
    meta/
  004-helpers-and-grants/    # phase 4: transitive helpers + grants (post-migrate)
    0002_create_rls_helpers.sql
    0003_grant_permissions.sql
  seed/
    seed.sql
```

### Scripts under `src/db/setup/`

| Script | Phase | What it does |
|---|---|---|
| `setup.ts` | 2 | Reads `002-*-schema-core/*.sql` and executes as `nucleus_owner`. Creates `auth` schema and `get/set_user_id`/`get/set_tenant_id` helpers. |
| `migrate-first.ts` | 3a | Runs *only* Drizzle migration `0000` via a temp folder with a patched `_journal.json`, then seeds the admin tenant and admin user rows. This is the bootstrap window described in [RLS.md](./RLS.md). |
| `migrate.ts` | 3b | Runs all remaining Drizzle migrations (`0001..N`). The migrator sees `0000` as already applied in `__drizzle_migrations` and skips it. |
| `setup-post.ts` | 4 | Reads `004-helpers-and-grants/*.sql` and executes. Creates transitive helpers and grants table privileges to `authenticated` / `nucleus_services`. |
| `seed.ts` | 5 | Reads `infra/postgres/seed/seed.sql` and executes. Demo data only; not required for the service to start. |

Phase 1 (`001-create-users/create-users.sql`) is **not** run by any of these
scripts. It runs inside the Docker postgres container's `init-db/` directory
at container start, because the roles must exist before any of the setup
scripts can connect as them. See `infra/docker/init-db/`.

### The `db:setup` entry point

```json
{
  "scripts": {
    "db:setup": "bun src/db/setup/setup.ts && bun src/db/setup/migrate-first.ts && bun src/db/setup/migrate.ts && bun src/db/setup/setup-post.ts && bun src/db/setup/seed.ts",
    "db:setup:no-seed": "bun src/db/setup/setup.ts && bun src/db/setup/migrate-first.ts && bun src/db/setup/migrate.ts && bun src/db/setup/setup-post.ts",
    "db:migrate": "bun src/db/setup/migrate.ts",
    "db:migrate-first": "bun src/db/setup/migrate-first.ts",
    "db:seed": "bun src/db/setup/seed.ts"
  }
}
```

### Notes on `migrate-first.ts`

This script exists to carve out the admin-tenant seed window between
Drizzle migrations `0000` and `0001+`. Key implementation details:

- **Reads the journal dynamically** to discover which file is migration
  `0000` rather than hardcoding `0000_bent_wildside`-style names.
- **Writes the temp folder to `os.tmpdir()`** rather than inside
  `infra/postgres/`, so a dying process doesn't leave stale migration
  folders that Drizzle will pick up on the next run.
- **Admin seed is inline**, not a separate script. The order is: copy
  journal entry 0 to temp dir → run drizzle migrator against temp dir →
  execute the admin-tenant seed SQL as `nucleus_owner` → clean up temp dir.
  All in one script so the ordering is obvious from reading one file.
- **`process.exit` on success only.** The `catch` branch owns `exit(1)` and
  the `finally` only closes the connection and deletes the temp dir. This
  fixes a bug in the reference implementation where `finally` called
  `exit(0)`, masking failures.

---

## Node services (identity-core, fulfillment-core, auth-gateway)

Uses `sequelize-cli` native tooling. Migrations at `src/migrations/`,
seeders at `src/seeders/`, configured via `.sequelizerc` at service root.

### Script catalog in `package.json`

Lifted from `Hr_employee_service` verbatim — same names, same semantics:

```json
{
  "scripts": {
    "m:gen": "npx sequelize-cli migration:generate --name ",
    "s:gen": "npx sequelize-cli seed:generate --name ",
    "db:migrate": "npx sequelize-cli db:migrate",
    "db:migrate:status": "npx sequelize-cli db:migrate:status",
    "db:migrate:undo": "npx sequelize-cli db:migrate:undo",
    "db:migrate:undo:all": "npx sequelize-cli db:migrate:undo:all",
    "db:seed:all": "npx sequelize-cli db:seed:all",
    "db:seed:undo": "npx sequelize-cli db:seed:undo",
    "db:seed:undo:all": "npx sequelize-cli db:seed:undo:all",
    "db:setup-rls": "node src/scripts/create-nucleus-owner-role.js && npm run db:migrate",
    "db:setup-rls:undo": "npx sequelize-cli db:migrate:down --name YYYYMMDDHHMMSS-add-rls-functions-and-policies.js",
    "db:check-rls": "node src/scripts/list-policies.js",
    "db:setup": "npm run db:setup-rls && npm run db:seed:all"
  }
}
```

`db:setup-rls` is HR-service-native and does the load-bearing work:

1. `node src/scripts/create-nucleus-owner-role.js` — connects as the DB
   superuser, creates the `nucleus_owner` role if missing, grants it to
   the current user. This must happen before migrations because migration
   files reference `nucleus_owner` in policies.
2. `npm run db:migrate` — runs all migrations via `sequelize-cli`, in
   timestamp order.

`db:setup` is the single entry point, combining `db:setup-rls` with
`db:seed:all` for demo data.

### Migration ordering

Migrations live in `src/migrations/` and run in filename order. The
canonical ordering for a Turnstyle Node service:

```
YYYYMMDDHHMMSS-create-tenants.js
YYYYMMDDHHMMSS-create-users.js
YYYYMMDDHHMMSS-create-memberships.js
YYYYMMDDHHMMSS-seed-admin-tenant.js             # ← admin seed lives here
YYYYMMDDHHMMSS-create-<rest of service tables>.js
...
YYYYMMDDHHMMSS-add-rls-functions-and-policies.js  # ← matches HR service
```

The admin-tenant seed is a **migration file, not a seeder**, because
subsequent migrations create tables with RLS policies that reference the
admin tenant row. `sequelize-cli db:seed:all` runs after all migrations,
which is too late. See [RLS.md](./RLS.md#the-admin-tenant-and-the-bootstrap-window).

The RLS functions/policies migration is named to match the HR service's
`20240522000000-add-rls-functions-and-policies.js` for grep-ability.

### Scripts under `src/scripts/`

| Script | Purpose |
|---|---|
| `create-nucleus-owner-role.js` | Runs before `db:migrate`. Creates `nucleus_owner` postgres role. Direct port from `Hr_employee_service`. |
| `list-policies.js` | `db:check-rls` — lists all RLS policies in the database. Direct port from HR service. |

No `infra/postgres/` phase directories on Node services. `infra/` contains
only Docker artifacts.

---

## Python service (scanner-ingest)

Hybrid of both approaches. Raw SQL phases for things the ORM can't do, and
Alembic for the schema migrations themselves.

### Phase layout

```
infra/postgres/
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
alembic.ini                 # at service root
```

`alembic.ini` contains:

```ini
[alembic]
script_location = infra/postgres/003-alembic
```

### Setup entry point

A single `Makefile` target (matching nat-bindings' convention) runs the
phases in order:

```makefile
db-setup:
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/002-scanner-schema-core/0000_create_scanner_schema.sql
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/002-scanner-schema-core/0001_create_core_scanner.sql
	alembic upgrade head
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/004-helpers-and-grants/0002_create_rls_helpers.sql
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/004-helpers-and-grants/0003_grant_permissions.sql
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/seed/seed.sql
```

The admin-tenant seed for scanner-ingest lives inside its first Alembic
revision, same pattern as the Sequelize services.

`001-create-users/create-users.sql` runs via the Docker postgres
`init-db/` mechanism, same as the Bun services.

---

## Why three different pipelines

Because cross-stack layout parity was the wrong goal once I actually looked
at the reference codebases:

- **Bun services** need the phase-based split because Drizzle can't own the
  RLS helper creation or the admin-seed window. Fighting Drizzle by forcing
  everything into its migrator produces brittle setup code.
- **Node services** use Sequelize, whose migrator *can* execute arbitrary
  SQL inside migration files. The HR service demonstrated this pattern
  works; copying it verbatim is honest to the reference.
- **Python** is a hybrid because Alembic is mid-way between the two — it
  can execute arbitrary SQL in revisions but the ergonomics for multi-phase
  bring-up are worse than raw `psql` commands in a Makefile.

The alternative — forcing all three stacks into the phase-based layout —
would have required `.sequelizerc` pointed at
`infra/postgres/003-sequelize/migrations/`, writing a custom setup
orchestrator that calls out to `sequelize-cli` as a subprocess, and
diverging from the HR service shape candidates will otherwise recognize.
Not worth it for cosmetic parity.

The senior cross-stack round should surface this divergence as a "tell me
what's different between identity-core and box-office, and why" question.

## References

- Layout: [LAYOUT.md](./LAYOUT.md)
- RLS model: [RLS.md](./RLS.md)
- Stacks: [STACKS.md](./STACKS.md)
- Seeded bugs that touch DB setup: [SETUP.md](./SETUP.md)
