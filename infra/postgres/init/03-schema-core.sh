#!/usr/bin/env bash
#
# 03-schema-core.sh
#
# For each of the SIX platform databases (NOT auth_gateway), install:
#   * the `auth` schema
#   * the three RLS helper functions documented in 04-rls-and-roles.md
#   * a stub `auth._memberships_stub` so auth.user_tenant_ids() always
#     resolves, even before the real public.memberships projection
#     lands
#
# We deliberately skip auth_gateway. Vendor boundary database has no
# RLS, no auth.* helpers, no tenant_id columns.
#
# Runs as the postgres superuser at first boot via
# /docker-entrypoint-initdb.d. The .sh extension is honored by the
# official postgres image alongside .sql files.

set -euo pipefail

PLATFORM_DBS=(identity_core box_office support_core fulfillment_core payment_gateway scanner_ingest)

for db in "${PLATFORM_DBS[@]}"; do
  echo "[03-schema-core] installing auth.* into $db"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" <<'SQL'
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO nucleus_owner, nucleus_services, authenticated;

CREATE OR REPLACE FUNCTION auth.get_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE AS $fn$
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
  $fn$;

CREATE OR REPLACE FUNCTION auth.get_user_id() RETURNS uuid
  LANGUAGE sql STABLE AS $fn$
    SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
  $fn$;

-- Per-transaction GUC setters. Called as the first statement inside
-- every transaction opened by createSecureClient / createSystemClient
-- (see services/*/src/db/index.ts and reference/src/db/setup/setup-db.ts).
-- set_config(..., true) is the function form of SET LOCAL, so the
-- value clears automatically at commit/rollback — the safety net that
-- makes pooled connections safe across tenants.
--
-- SECURITY DEFINER + restrictive search_path lets nucleus_services /
-- authenticated (neither of which owns the auth schema) call these
-- helpers without needing DML on app-level tables.

CREATE OR REPLACE FUNCTION auth.init(p_user_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $fn$
  BEGIN
    PERFORM set_config('app.user_id', p_user_id::text, true);
    -- app.tenant_id is intentionally NOT set here. Tenant is resolved
    -- from memberships on every query via auth.user_tenant_ids(),
    -- which the authenticated-role RLS policies invoke.
  END
  $fn$;

CREATE OR REPLACE FUNCTION auth.init_tenant(p_tenant_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, public
  AS $fn$
  BEGIN
    PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  END
  $fn$;

-- Stub fallback so auth.user_tenant_ids resolves even before any
-- service has populated the real public.memberships projection.
CREATE TABLE IF NOT EXISTS auth._memberships_stub (
  user_id    uuid NOT NULL,
  tenant_id  uuid NOT NULL,
  revoked_at timestamptz
);

CREATE OR REPLACE FUNCTION auth.user_tenant_ids(p_user_id uuid)
  RETURNS SETOF uuid LANGUAGE plpgsql STABLE AS $fn$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'memberships'
    ) THEN
      RETURN QUERY EXECUTE
        'SELECT tenant_id FROM public.memberships
          WHERE user_id = $1 AND revoked_at IS NULL'
        USING p_user_id;
    ELSE
      RETURN QUERY
        SELECT tenant_id FROM auth._memberships_stub
        WHERE user_id = p_user_id AND revoked_at IS NULL;
    END IF;
  END
  $fn$;

GRANT EXECUTE ON FUNCTION auth.get_tenant_id()        TO nucleus_services, authenticated;
GRANT EXECUTE ON FUNCTION auth.get_user_id()          TO nucleus_services, authenticated;
GRANT EXECUTE ON FUNCTION auth.user_tenant_ids(uuid)  TO nucleus_services, authenticated;
GRANT EXECUTE ON FUNCTION auth.init(uuid)             TO nucleus_services, authenticated;
GRANT EXECUTE ON FUNCTION auth.init_tenant(uuid)      TO nucleus_services, authenticated;

-- Hand the auth schema and its baseline contents to nucleus_owner so
-- per-service setup phases (running as nucleus_owner) can install
-- service-specific helper overrides — for example, support-core's
-- auth.user_tenant_ids reads public.users directly because that
-- service has no membership join table, so the init's plpgsql version
-- falling back to auth._memberships_stub is wrong for it. Without
-- this hand-off, every service that needs an override fails its
-- setup phase with "permission denied for schema auth".
ALTER SCHEMA auth OWNER TO nucleus_owner;
ALTER TABLE auth._memberships_stub OWNER TO nucleus_owner;
ALTER FUNCTION auth.get_tenant_id() OWNER TO nucleus_owner;
ALTER FUNCTION auth.get_user_id() OWNER TO nucleus_owner;
ALTER FUNCTION auth.user_tenant_ids(uuid) OWNER TO nucleus_owner;
ALTER FUNCTION auth.init(uuid) OWNER TO nucleus_owner;
ALTER FUNCTION auth.init_tenant(uuid) OWNER TO nucleus_owner;
SQL
done

echo "[03-schema-core] done"
