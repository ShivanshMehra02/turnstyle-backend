-- Phase 002.1: RLS context-reading functions.
--
-- The session-scoped variables `app.tenant_id` and `app.user_id` are
-- set by app/sql/engine.py inside session_scope() via SET LOCAL on
-- every transaction. These functions are what the RLS policies created
-- in alembic call to read those variables.
--
-- `auth.user_tenant_ids` is a stub for scanner-ingest: end users do not
-- query this database directly (the only `authenticated` access path
-- is the JWT-bearing POST /scan, which resolves a tenant_id from the
-- token and uses the nucleus_services role). The function exists so
-- the three-policy template in app/sql/rls.py can be applied uniformly
-- with the other Turnstyle services.

CREATE OR REPLACE FUNCTION auth.get_tenant_id() RETURNS uuid AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION auth.get_user_id() RETURNS uuid AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION auth.user_tenant_ids(uid uuid) RETURNS SETOF uuid AS $$
  SELECT NULL::uuid WHERE false;
$$ LANGUAGE sql STABLE;

GRANT EXECUTE ON FUNCTION auth.get_tenant_id() TO nucleus_services, authenticated;
GRANT EXECUTE ON FUNCTION auth.get_user_id() TO nucleus_services, authenticated;
GRANT EXECUTE ON FUNCTION auth.user_tenant_ids(uuid) TO nucleus_services, authenticated;
