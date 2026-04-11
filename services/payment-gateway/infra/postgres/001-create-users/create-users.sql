-- Roles for payment-gateway. Run by the Postgres container at first boot.
--
-- nucleus_owner: the role the service connects as. Bypasses RLS via the
--                permissive owner policies emitted by Drizzle.
-- nucleus_services: referenced by the system_access policies the Drizzle
--                   schema generates. The role must exist for those CREATE
--                   POLICY statements to apply, even though this service
--                   does not actually use it (vendor boundary, no callers
--                   beyond nucleus_owner).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_owner') THEN
    CREATE ROLE nucleus_owner LOGIN PASSWORD 'nucleus_owner';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_services') THEN
    CREATE ROLE nucleus_services NOLOGIN;
  END IF;
END
$$;
