-- 01-roles.sql
--
-- Cluster-wide role bootstrap. Runs exactly once on first boot of the
-- Postgres container, via /docker-entrypoint-initdb.d. Creates every
-- role the platform needs in a single place so no per-service migration
-- ever has to.
--
-- Read backend/docs/context/04-rls-and-roles.md before touching this.
-- The role model is locked: three platform roles for the six tenant-
-- scoped services, plus two private roles for auth-gateway (the vendor
-- boundary). The platform roles MUST NOT exist inside the auth_gateway
-- database — see 02-databases.sql for how that's enforced.
--
-- Everything is wrapped in DO blocks with IF NOT EXISTS guards so this
-- script is safe to re-run if an operator ever needs to. The init
-- mechanism only runs it on first boot, but reruns shouldn't break.

-- ---------- platform roles ----------

-- The three platform roles follow the three-pool pattern: each service
-- connects to Postgres with three DISTINCT pools (owner, services,
-- authenticated), each logging in directly as the matching role. No
-- `SET ROLE` escalation anywhere — that's an antipattern in this
-- codebase because it relies on role inheritance, and inherited
-- effective table ownership silently bypasses RLS. Read
-- docs/context/04-rls-and-roles.md for the full pattern.

DO $$
BEGIN
  -- nucleus_owner: migration + bootstrap role. BYPASSRLS is the
  -- explicit Postgres attribute that exempts this role from row-level
  -- security. We use the attribute instead of relying on table
  -- ownership because ownership bypass is silent and can't be
  -- turned off per-query. Never appears in any service's request-path
  -- pool — only in the dedicated owner pool that runs migrations,
  -- seeds, and the handful of platform-global operations that must
  -- write across tenants (CreateTenant, tenant provisioning).
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_owner') THEN
    CREATE ROLE nucleus_owner LOGIN PASSWORD 'nucleus_owner_dev'
      BYPASSRLS CREATEDB CREATEROLE;
  ELSE
    ALTER ROLE nucleus_owner WITH BYPASSRLS;
  END IF;

  -- nucleus_services: service-to-service runtime role. Tenant-scoped
  -- via auth.get_tenant_id(). The application's `createSystemClient`
  -- wrapper opens a transaction on the services pool and calls
  -- `SELECT auth.init_tenant($1)` to set app.tenant_id inside the tx.
  --
  -- NOINHERIT is load-bearing: without it, any future `GRANT
  -- nucleus_owner TO nucleus_services` silently gives this role
  -- effective table ownership via role inheritance, which in turn
  -- bypasses RLS for every query. With NOINHERIT, membership must
  -- be activated explicitly via SET ROLE — and our pattern forbids
  -- SET ROLE, so this role only ever wields its own direct grants.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_services') THEN
    CREATE ROLE nucleus_services LOGIN NOINHERIT PASSWORD 'nucleus_services_dev';
  ELSE
    ALTER ROLE nucleus_services WITH NOINHERIT;
  END IF;

  -- authenticated: end-user runtime role for direct REST traffic from
  -- admin-ui or the buyer SPA. Tenant-scoped via
  -- auth.user_tenant_ids(auth.get_user_id()). The application's
  -- `createSecureClient` wrapper opens a transaction on the
  -- authenticated pool and calls `SELECT auth.init($1)` with the
  -- JWT sub to set app.user_id. NOINHERIT for the same reason as
  -- nucleus_services.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated LOGIN NOINHERIT PASSWORD 'authenticated_dev';
  ELSE
    ALTER ROLE authenticated WITH NOINHERIT;
  END IF;

  -- nucleus_migrator: optional separate migration principal that has
  -- nucleus_owner granted to it. Migration tooling logs in as this
  -- and SET ROLEs to nucleus_owner. Keeps the owner role itself
  -- password-less in tighter deploys. We expose it here so the
  -- pattern is documented even though dev migrations log in as
  -- nucleus_owner directly.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_migrator') THEN
    CREATE ROLE nucleus_migrator LOGIN PASSWORD 'nucleus_migrator_dev';
    GRANT nucleus_owner TO nucleus_migrator;
  END IF;
END
$$;

-- ---------- Sequelize escape hatch: GRANT owner TO services ----------
--
-- The Drizzle and Python services implement the canonical three-pool
-- pattern: a separate connection pool per role, logging in directly
-- with that role's password. `SET ROLE` is forbidden.
--
-- The TWO Sequelize services (identity-core, fulfillment-core) cannot
-- implement the three-pool pattern cleanly because `sequelize-
-- typescript` registers models on a single Sequelize instance (the
-- decorator metadata mutates the class prototype, so the same model
-- class can't be attached to two instances). Those services
-- therefore run a single pool as `nucleus_services` and escalate
-- explicitly via `SET LOCAL ROLE nucleus_owner` inside their
-- `withOwnerTxn` helper.
--
-- To make that work, `nucleus_services` needs membership in
-- `nucleus_owner`. The safety rails are still in place:
--
--   1. `nucleus_services` is NOINHERIT (above), so membership does
--      NOT auto-apply. A query issued without SET ROLE runs with
--      only nucleus_services's own direct grants and hits RLS.
--   2. `nucleus_owner` is BYPASSRLS (above), so when SET ROLE is
--      active the query intentionally bypasses RLS — that's what
--      withOwnerTxn is for.
--   3. `SET LOCAL ROLE` is scoped to the transaction and clears at
--      commit/rollback, so there's no cross-checkout bleed.
--   4. Every withOwnerTxn call site is greppable and intentional.
--      The Drizzle services are forbidden from using SET ROLE and
--      any new occurrence in those services is a review gate.
--
-- `make db-smoke` asserts that nucleus_services connections WITHOUT
-- the explicit SET ROLE escalation see zero cross-tenant rows; it
-- catches any regression that accidentally lands SET ROLE in a
-- Drizzle service or forgets to set app.tenant_id in a Sequelize
-- one.
GRANT nucleus_owner TO nucleus_services;
-- Same rationale for `authenticated`: identity-core's /v1/me and
-- similar end-user reads need the authenticated-role RLS policies
-- (memberships-based) instead of the tenant-bound services ones.
-- Again NOINHERIT means the escalation is explicit and auditable.
GRANT authenticated TO nucleus_services;

-- ---------- auth-gateway roles ----------
--
-- These live in a SEPARATE database (auth_gateway) and have NO grants
-- in any of the platform databases. The vendor boundary lives at the
-- DB+role layer; if the auth-gateway service is ever pointed at a
-- platform database, it will fail to log in. The boot-time
-- current_database() check in services/auth-gateway/src/lib/db-guard.ts
-- is the belt-and-braces.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'auth_gateway_owner') THEN
    CREATE ROLE auth_gateway_owner LOGIN PASSWORD 'auth_gateway_owner_dev'
      CREATEDB;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'auth_gateway_app') THEN
    CREATE ROLE auth_gateway_app LOGIN PASSWORD 'auth_gateway_app_dev';
  END IF;
END
$$;
