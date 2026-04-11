# Row-Level Security (RLS)

Turnstyle enforces tenant isolation at the database layer using PostgreSQL
Row-Level Security. Every tenant-scoped table has RLS enabled with three
policies — one per postgres role. Services connect as non-owner roles and
set a per-request session context that policies read via helper functions.

This is the same pattern used in the reference Nucleus Cloud codebase
(`Hr_employee_service`, the Bun Drizzle services). Turnstyle copies it
faithfully — this doc describes what gets copied and why.

## The three postgres roles

| Role | Purpose | How it connects | Policy scope |
|---|---|---|---|
| `nucleus_owner` | RLS bypass. Runs migrations, admin operations, the seed step. | Local/admin only; never by a running service | `USING (true)` — sees everything |
| `nucleus_services` | Service-to-service (S2S). Used by services reading/writing on behalf of a specific tenant context set by the caller. | Every service's long-lived DB connection | `id = auth.get_tenant_id()` |
| `authenticated` | End-user requests. Used when a real human is driving the request via a JWT. | Services that handle user-facing traffic (box-office, support-core) | Transitively scoped via employees/memberships — user can only see tenants they belong to |

Every tenant-scoped table must have three policies:

```sql
CREATE POLICY "<table>_rls_policy" ON "<table>"
  AS PERMISSIVE FOR ALL
  TO "nucleus_owner"
  USING (true) WITH CHECK (true);

CREATE POLICY "<table>_system_access" ON "<table>"
  AS PERMISSIVE FOR ALL
  TO "nucleus_services"
  USING (tenant_id = auth.get_tenant_id())
  WITH CHECK (tenant_id = auth.get_tenant_id());

CREATE POLICY "<table>_authenticated_access" ON "<table>"
  AS PERMISSIVE FOR ALL
  TO "authenticated"
  USING (tenant_id IN (SELECT tenant_id FROM memberships WHERE user_id = auth.get_user_id()))
  WITH CHECK (tenant_id IN (SELECT tenant_id FROM memberships WHERE user_id = auth.get_user_id()));
```

The exact subselect for `authenticated` depends on the service's local notion
of "which users belong to which tenants." identity-core uses the
`memberships` table. Other services copy the pattern against their local
projection of memberships (see [STATE_SYNC.md](./STATE_SYNC.md)).

## Session context

Context is set per-request as **transaction-local** settings. Two helper
functions in the `auth` schema wrap `set_config`:

```sql
CREATE OR REPLACE FUNCTION auth.set_user_id(user_id TEXT) RETURNS void AS $$
BEGIN
  PERFORM set_config('auth.user_id', user_id, true);  -- `true` = local to txn
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION auth.set_tenant_id(tenant_id TEXT) RETURNS void AS $$
BEGIN
  PERFORM set_config('auth.tenant_id', tenant_id, true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

And two reader functions used inside policies:

```sql
CREATE OR REPLACE FUNCTION auth.get_user_id() RETURNS UUID AS $$
BEGIN RETURN current_setting('auth.user_id', true)::uuid;
EXCEPTION WHEN OTHERS THEN RETURN NULL; END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION auth.get_tenant_id() RETURNS UUID AS $$
BEGIN RETURN current_setting('auth.tenant_id', true)::uuid;
EXCEPTION WHEN OTHERS THEN RETURN NULL; END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;
```

The `true` third argument to `set_config` is **critical**: it scopes the
setting to the current transaction. When the transaction ends, the context
clears automatically. A service that forgets to open a transaction around a
request will leak context across requests on the same pooled connection.
This is a deliberate seeded bug in the round-3 interview matrix — see
[SETUP.md](./SETUP.md).

## Per-request middleware contract

Every request handler in every service (Bun, Node, Python) must:

1. Open a transaction.
2. Call `auth.set_tenant_id(<tenant_id_from_jwt_or_request_context>)`. For
   S2S calls, the tenant_id comes from the `RequestContext` proto field. For
   user calls, it comes from the validated JWT. **Never from the request
   body.** (Seeded bug: tenant_id from body, round 3.)
3. If the request is user-driven, also call `auth.set_user_id(<sub>)`.
4. Execute the handler's queries inside this transaction.
5. Commit (or rollback on error). Context clears with the transaction.

The ORM wrappers for this live at:

- Bun services: `src/db/index.ts` exports a `withRequestContext()` helper
- Node services: `src/middlewares/rls-context.ts` (Express middleware)
- Python: `app/sql/engine.py` provides an async context manager

## RLS bypass for admin paths

Migration runners, admin scripts, and the initial seed all need to bypass
RLS. They connect as `nucleus_owner` (Drizzle services) or call
`SET LOCAL ROLE nucleus_owner` inside a transaction (Sequelize services,
matching the HR service pattern). This role has a `USING (true)` policy on
every table, so no filtering is applied.

**Running services never connect as `nucleus_owner`.** If a service needs to
perform a cross-tenant read (e.g., the platform admin listing all tenants),
it does so as `nucleus_services` with the tenant_id set to the admin tenant,
and the admin tenant has elevated grants via explicit GRANT statements — not
via role escalation. See the bootstrap window below.

## The admin tenant and the bootstrap window

identity-core seeds a single **admin tenant** and an associated admin user
during database setup. The management layer (platform admin UI, ops
tooling, cross-tenant reports) runs as `nucleus_services` with the admin
tenant_id set in session context.

This creates an ordering problem for RLS policies on tables created *after*
the `tenants`/`users`/`memberships` tables. Those later policies reference
the membership table to check tenant access, and for the admin tenant to be
usable as a session context *at migration time*, the admin tenant row must
already exist.

The Drizzle services solve this with a **bootstrap window** between
migration 0000 and migrations 0001+:

1. Raw SQL phase `002-*-schema-core/` creates the `auth` schema and helper
   functions.
2. Drizzle migration `0000` creates `tenants`, `users`, `memberships` and
   enables RLS with policies.
3. **Bootstrap window**: seed the admin tenant and admin user rows as
   `nucleus_owner`. This is what `src/db/setup/migrate-first.ts` exists for.
4. Drizzle migrations `0001..N` create the rest of the service's tables with
   policies that reference the (now-populated) membership table.
5. Raw SQL phase `004-helpers-and-grants/` adds the transitive helpers
   (`auth.user_tenant_ids`, `auth.user_belongs_to_org`) and grants table
   privileges to `authenticated` and `nucleus_services`.

The Sequelize services achieve the same ordering by putting the admin-tenant
seed **inside a migration file** rather than in a seeder. `sequelize-cli`
runs seeders only after all migrations, which is too late — so seeds that
need to happen mid-migration-chain go in a migration. See
[DB_SETUP.md](./DB_SETUP.md) for the exact ordering.

## Helper functions beyond get/set

Phase `004-helpers-and-grants/0002_create_rls_helpers.sql` adds transitive
lookups used by policies on tables that aren't direct children of `tenants`:

```sql
-- Which tenants does a user belong to?
CREATE FUNCTION auth.user_tenant_ids(p_id uuid) RETURNS setof uuid ...

-- Does the current user belong to a given tenant?
CREATE FUNCTION auth.user_belongs_to_org(org_id uuid) RETURNS boolean ...

-- All tenants the current user has access to
CREATE FUNCTION auth.get_user_organizations() RETURNS TABLE(tenant_id uuid) ...
```

These are `SECURITY DEFINER STABLE` functions so the planner can cache them
within a statement and so they can break RLS recursion (a policy on table X
calling a function that queries table Y which itself has RLS policies that
might reference X).

## Why three policies per table, not one

A single policy `TO PUBLIC USING (tenant_id = auth.get_tenant_id())` would
be simpler to read but wrong for two reasons:

1. **`nucleus_owner` would need a different code path** to bypass, typically
   `ALTER TABLE ... DISABLE ROW LEVEL SECURITY` during migrations. That's
   session-level, racy, and error-prone. Having `nucleus_owner` as an
   explicit policy target with `USING (true)` is cleaner.
2. **`authenticated` needs a transitive check**, not a direct `tenant_id`
   match. Users don't have a single tenant_id; they have memberships in
   potentially multiple tenants. The subselect is necessary.

The three-policy pattern was inherited from the HR service and the Bun
Drizzle services. Turnstyle preserves it unchanged.

## Interview notes

RLS is the subject of multiple round-3 exercises across roles. Seeded bugs
include tenant_id-from-body, missing `withRequestContext` wrap on a worker
path, and a policy that forgets the `WITH CHECK` clause (allowing writes
into tenants the user can't read from). See [SETUP.md](./SETUP.md) for the
full matrix.

## References

- Phase-by-phase DB setup: [DB_SETUP.md](./DB_SETUP.md)
- State-sync model (which relies on RLS for isolation): [STATE_SYNC.md](./STATE_SYNC.md)
- Layout (where these files live per-stack): [LAYOUT.md](./LAYOUT.md)
