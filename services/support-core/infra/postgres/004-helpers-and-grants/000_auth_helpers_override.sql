-- Override the platform-default auth.user_tenant_ids with a support-core-
-- specific version that reads public.users directly. The init script
-- (infra/postgres/init/03-schema-core.sh) installs a plpgsql variant that
-- looks at public.memberships and falls back to auth._memberships_stub —
-- correct for services that have a membership join table, wrong for
-- support-core where users.tenant_id is the source of truth.
--
-- Lives in phase-004 (post-migration) because public.users doesn't
-- exist until the Drizzle 0000 migration completes. SQL functions
-- resolve their bodies at CREATE time, so this MUST come after Drizzle.
-- Idempotent — re-running CREATE OR REPLACE on a function we own is a
-- no-op. Schema ownership was handed to nucleus_owner by the init
-- script's ALTER SCHEMA; otherwise this CREATE OR REPLACE would fail
-- with "permission denied for schema auth".

CREATE OR REPLACE FUNCTION auth.user_tenant_ids(p_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT tenant_id FROM public.users WHERE id = p_user_id
$$;

GRANT EXECUTE ON FUNCTION auth.user_tenant_ids(uuid) TO nucleus_services, authenticated;
