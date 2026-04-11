-- Three-role bootstrap. See backend/docs/architecture/RLS.md.
--
-- NOTE: in the root compose stack, the platform roles are created
-- centrally by backend/infra/postgres/init/01-roles.sql before any
-- service-level migration runs. This file is kept around for the
-- per-service standalone compose path (when scanner-ingest is run
-- in isolation) and is now idempotent so re-running it against the
-- shared cluster is a no-op.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_owner') THEN
    CREATE ROLE nucleus_owner LOGIN PASSWORD 'nucleus_owner_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_services') THEN
    CREATE ROLE nucleus_services LOGIN PASSWORD 'nucleus_services_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated LOGIN PASSWORD 'authenticated_dev';
  END IF;
END
$$;

GRANT nucleus_owner TO CURRENT_USER;
