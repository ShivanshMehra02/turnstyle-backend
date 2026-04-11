# RLS, Postgres roles, and per-request session setup

## The three roles
Defined in `infra/postgres/init/01-roles.sql`. Identical across every
platform DB. **Read the whole file before touching any of this.** The
role attributes are load-bearing.

| Role | Purpose | Attribute | Auth identity |
|---|---|---|---|
| `nucleus_owner` | Migrations, seeds, the handful of platform-global writes (CreateTenant). | `BYPASSRLS CREATEDB CREATEROLE` | Used ONLY by the owner pool. Never appears in a request-path pool. |
| `nucleus_services` | Service-to-service calls. Tenant-scoped. | `LOGIN NOINHERIT` | Caller opens a tx on the services pool, the wrapper runs `SELECT auth.init_tenant($1)` which sets `app.tenant_id`. |
| `authenticated` | Direct user requests. User-scoped. | `LOGIN NOINHERIT` | Middleware validates JWT, caller opens a tx on the authenticated pool, the wrapper runs `SELECT auth.init($1)` which sets `app.user_id` and resolves memberships. |
| `auth_gateway_owner` † | Migration role for the `auth_gateway` database. | `LOGIN CREATEDB` | Sequelize migration runner. |
| `auth_gateway_app` †   | Runtime principal for auth-gateway. | `LOGIN` | auth-gateway's single pool. |

† `auth_gateway_*` roles live in a **separate database** (`auth_gateway`)
and have NO grants in any platform DB. auth-gateway is the vendor
boundary; it enforces the boundary at the DB+role layer, not via RLS.
The auth_gateway database has **no RLS** and **no `tenant_id` columns**
on purpose (see `05-auth-identity-seam.md`). The boot-time
`current_database()` check in `services/auth-gateway/src/lib/db-guard.ts`
is the cheap insurance against a misconfigured mount.

## Why `BYPASSRLS` and `NOINHERIT` (the round-1 candidate trap)

The naive pattern — seen in early drafts of this codebase and in lots
of SaaS tutorials — is to give `nucleus_services` membership in
`nucleus_owner` via `GRANT nucleus_owner TO nucleus_services`, then
have application code `SET LOCAL ROLE nucleus_owner` inside a helper
when a genuine cross-tenant operation is needed. **That pattern
silently bypasses RLS** because:

1. `CREATE ROLE nucleus_services LOGIN PASSWORD ...` defaults to
   `INHERIT=true`.
2. With `INHERIT=true`, a member of `nucleus_owner` automatically
   wields every privilege of `nucleus_owner`, including effective
   table ownership on every table the owner created.
3. Postgres exempts table owners from RLS policies unless the table
   has `FORCE ROW LEVEL SECURITY` set.
4. Net effect: every query under `nucleus_services` runs with RLS
   effectively disabled. Tests pass because the assertions are
   trivially satisfied when every row is visible.

This is a bug we shipped and then caught the hard way. Scanner-ingest
found it (changelog `2026-04-08-scanner-ingest-postbootstrap.md`
Gap #4). The fix is two-part:

- **`nucleus_owner BYPASSRLS`** — use the explicit Postgres attribute
  to exempt the owner role, not implicit table ownership. Explicit is
  auditable; implicit is a footgun.
- **`nucleus_services NOINHERIT`** — even if a GRANT ever lands (for
  legacy compatibility or a specific operation that needs SET ROLE),
  NOINHERIT forces it to be explicitly activated. `nucleus_services`
  queries run with only their direct grants.

The RLS smoke test at `infra/postgres/smoke/rls-bypass-check.sh`
(invoked via `make db-smoke`) exercises a cross-tenant read under
`nucleus_services` in every platform DB and fails CI if any row leaks.

## The three-pool connection pattern (MANDATORY)

Every service that touches tenant-scoped tables runs **three** Postgres
connection pools, each logging in directly with its own role's
credentials. See `reference/src/db/setup/setup-db.ts` for the canonical
TypeScript shape. Ports to Sequelize (`identity-core`,
`fulfillment-core`) and SQLAlchemy (`scanner-ingest`) follow the same
structure.

```ts
// Three pools, three roles, three passwords. No SET ROLE anywhere.
interface Pools {
  owner:         { sql: Sql; db: Db };  // nucleus_owner         (BYPASSRLS)
  services:      { sql: Sql; db: Db };  // nucleus_services      (NOINHERIT)
  authenticated: { sql: Sql; db: Db };  // authenticated         (NOINHERIT)
}
```

All request handlers go through one of three wrappers:

```ts
// Request serving a logged-in human: authenticated pool.
export async function createSecureClient<T>(
  userId: string,
  fn: (tx: Db) => Promise<T>,
): Promise<T> {
  const { authenticated } = getPools();
  return authenticated.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT auth.init(${userId})`);
    return fn(tx);
  });
}

// Request serving a tenant-scoped service-to-service call: services pool.
export async function createSystemClient<T>(
  tenantId: string,
  fn: (tx: Db) => Promise<T>,
): Promise<T> {
  const { services } = getPools();
  return services.db.transaction(async (tx) => {
    await tx.execute(sql`SELECT auth.init_tenant(${tenantId})`);
    return fn(tx);
  });
}

// Migrations, seeds, platform-global writes (CreateTenant).
// Owner has BYPASSRLS, so no GUC setup is needed.
export async function createOwnerClient<T>(
  fn: (tx: Db) => Promise<T>,
): Promise<T> {
  const { owner } = getPools();
  return owner.db.transaction(async (tx) => fn(tx));
}
```

**`SET LOCAL ROLE` is an antipattern in this codebase with ONE
documented exception** — the Sequelize services (`identity-core` and
`fulfillment-core`). `sequelize-typescript` attaches model classes to
a single Sequelize instance via prototype mutation, so the three-pool
pattern (which requires three distinct ORM instances) cannot be
implemented cleanly there. Those two services run a single pool
logging in directly as `nucleus_services` and escalate via
`SET LOCAL ROLE nucleus_owner` inside `withOwnerTxn` (and
`SET LOCAL ROLE authenticated` inside `withAuthenticatedTxn`).

The safety posture survives the escape hatch because:

1. `nucleus_services` is **`NOINHERIT`**, so the `GRANT nucleus_owner
   TO nucleus_services` (re-added specifically for this escape
   hatch) does NOT cause owner privileges to auto-apply. The
   membership must be activated explicitly via `SET ROLE`.
2. `nucleus_owner` is **`BYPASSRLS`** via the explicit Postgres
   attribute, not via table ownership. The bypass is intentional and
   audit-visible — exactly what `withOwnerTxn` is for.
3. Every `SET LOCAL ROLE` call site in the codebase is
   **greppable and intentional**, and all of them live in
   `services/identity-core/src/db/session.ts` and
   `services/fulfillment-core/src/db/index.ts`. Any occurrence in a
   Drizzle or Python service is a review gate.
4. `make db-smoke` asserts that `nucleus_services` connections
   *without* the explicit SET ROLE escalation cannot see
   cross-tenant rows, catching any regression that accidentally
   leaks owner privileges into the services path.

**In every other service — box-office, support-core, payment-gateway,
scanner-ingest — `SET LOCAL ROLE` is forbidden.** Those services use
the canonical three-pool pattern above. Delete any SET ROLE call you
find there and route through the correct pool instead.

The three password env vars come from `.env` / `.env.example`:
`NUCLEUS_OWNER_PASSWORD`, `NUCLEUS_SERVICES_PASSWORD`,
`AUTHENTICATED_PASSWORD`. `docker-compose.yml` propagates them via
`env_file: .env`. Each service's `src/db/index.ts` constructs the three
pools by swapping `(username, password)` into the base `DATABASE_URL`
using the pattern in `reference/src/db/setup/config.ts::buildDatabaseUrl`.

## The `auth.*` helpers
Defined in `infra/postgres/init/03-schema-core.sh` (phase-002 stubs) and
reinstalled in each service's `infra/postgres/004-helpers-and-grants/`
(phase-004 real implementations). The shape:

```sql
-- phase-002 stubs — installed cluster-wide by the init script.

CREATE OR REPLACE FUNCTION auth.get_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
  $$;

CREATE OR REPLACE FUNCTION auth.get_user_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
  $$;

CREATE OR REPLACE FUNCTION auth.user_tenant_ids(p_user_id uuid)
  RETURNS SETOF uuid LANGUAGE plpgsql STABLE AS $$ ... $$;
```

```sql
-- phase-004 installed per service under 004-helpers-and-grants/.
-- These are what `createSecureClient` / `createSystemClient` call.

CREATE OR REPLACE FUNCTION auth.init(p_user_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER AS $$
  BEGIN
    PERFORM set_config('app.user_id', p_user_id::text, true);
    -- app.tenant_id is intentionally NOT set here — tenant is resolved
    -- from memberships on every query via auth.user_tenant_ids().
  END
  $$;

CREATE OR REPLACE FUNCTION auth.init_tenant(p_tenant_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER AS $$
  BEGIN
    PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  END
  $$;
```

Each service's `auth.user_tenant_ids(uuid)` reads from the **local**
`public.memberships` projection in whichever DB it runs in. The init
script's default falls back to `auth._memberships_stub` in DBs that
haven't yet populated memberships; every service overrides this in
phase-004 with the real implementation pointing at its own projection.

## RLS policy shape for tenant-scoped tables

Every tenant-scoped table gets three PERMISSIVE policies:

```sql
ALTER TABLE <tbl> ENABLE ROW LEVEL SECURITY;

-- Owner has BYPASSRLS so this is redundant, but it documents intent.
CREATE POLICY <tbl>_owner_access ON <tbl>
  AS PERMISSIVE FOR ALL TO nucleus_owner
  USING (true) WITH CHECK (true);

-- Services: tenant set via auth.init_tenant()
CREATE POLICY <tbl>_system_access ON <tbl>
  AS PERMISSIVE FOR ALL TO nucleus_services
  USING (tenant_id = auth.get_tenant_id())
  WITH CHECK (tenant_id = auth.get_tenant_id());

-- Authenticated: tenant set via memberships lookup
CREATE POLICY <tbl>_authenticated_access ON <tbl>
  AS PERMISSIVE FOR ALL TO authenticated
  USING (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())))
  WITH CHECK (tenant_id = ANY (SELECT * FROM auth.user_tenant_ids(auth.get_user_id())));
```

`FORCE ROW LEVEL SECURITY` is **not required** under the three-pool +
BYPASSRLS + NOINHERIT pattern — scanner-ingest's earlier FORCE +
RESTRICTIVE backfill (`services/scanner-ingest/infra/postgres/003-alembic/versions/20260408_0003_rls_restrictive_system.py`)
is belt-and-braces that can stay as a consistency marker, but it's no
longer load-bearing.

## Why this matters

- A bug that forgets to `auth.init_tenant(...)` before a query returns
  **zero rows** (because `auth.get_tenant_id()` returns NULL and
  `tenant_id = NULL` is never true). Fail-closed, not fail-open.
- A service that mistakenly uses an `authenticated` connection for
  service-to-service work will fail because the caller's memberships
  don't include the target tenant.
- Round-3 PR review seeds include at least one bug where the PR reads
  `tenant_id` from the request body instead of from the session GUC.
  That's the exact thing RLS is here to prevent.

## What candidates miss

- That RLS is on **every** tenant table, including cross-service
  projections maintained by the sync chain. They assume projection
  tables are "internal" and don't need RLS.
- That `auth.user_tenant_ids` is a function returning SETOF uuid, not
  a column.
- That `SET LOCAL` is per-transaction. If you reuse a connection
  without wrapping in `.transaction()`, the GUCs leak.
- That the three pools are intentional. They'll see `nucleus_owner`
  referenced from migrations and wonder why it's not in the request
  path. The answer: **BYPASSRLS**. The owner pool exists so it can
  legitimately ignore tenant isolation for platform-global writes.
- That `SET LOCAL ROLE` looks reasonable in isolation but leaks
  privileges in this particular cluster because of the inheritance
  shape. The canonical tell is any service that connects with one
  URL and does `SET LOCAL ROLE` inside the helper.

## What you (Claude Code) need to build when you add a new service

1. `src/db/index.ts` with the three-pool shape. Copy the skeleton from
   `reference/src/db/setup/setup-db.ts` and the password-swapping
   helper from `reference/src/db/setup/config.ts::buildDatabaseUrl`.
2. `infra/postgres/004-helpers-and-grants/*.sql` with the real
   `auth.init` / `auth.init_tenant` functions (as `SECURITY DEFINER`)
   and the runtime grants for `nucleus_services` + `authenticated`
   on your new tables.
3. Tenant-scoped tables with the three-policy shape above.
4. Tests that explicitly run under `nucleus_services` (not
   `nucleus_owner`) and assert both the positive case AND the
   cross-tenant invisibility case.
5. A migration runner that uses the owner pool (or a standalone
   connection as `nucleus_owner`) — never a `SET ROLE` escalation.
