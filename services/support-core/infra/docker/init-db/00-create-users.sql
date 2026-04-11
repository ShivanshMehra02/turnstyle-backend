-- Runs at postgres container init via docker-entrypoint-initdb.d, only
-- when support-core is brought up by its own per-service compose. The
-- root backend compose mounts backend/infra/postgres/init/ instead and
-- this file is unused there.
--
-- Idempotent so re-running against an already-bootstrapped cluster is
-- a no-op. See backend/docs/architecture/RLS.md for the role model.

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
GRANT ALL PRIVILEGES ON DATABASE postgres TO nucleus_services;
GRANT ALL PRIVILEGES ON DATABASE postgres TO authenticated;
