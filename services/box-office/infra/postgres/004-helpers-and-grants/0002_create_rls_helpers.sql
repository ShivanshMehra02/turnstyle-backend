-- Phase 004: post-Drizzle raw SQL.
--
-- Replaces the stub `auth.user_tenant_ids()` with the real implementation
-- now that the projection tables (which the function reads from) exist.
-- box-office does not yet hold a memberships projection table — buyers
-- are global and the only "tenant access" via authenticated role today
-- is the buyer reading their own rows. So we keep this as the empty set;
-- when memberships sync lands, this is the function to extend.
--
-- The point of having it here (rather than leaving the stub from 002) is
-- so the seam is in the right place for later edits.
CREATE OR REPLACE FUNCTION auth.user_tenant_ids(p_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql STABLE AS $$
  SELECT NULL::uuid WHERE false
$$;
