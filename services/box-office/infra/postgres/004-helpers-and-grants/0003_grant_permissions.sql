-- Phase 004: grants.
--
-- Drizzle migrations create tables as the connection's current user
-- (nucleus_owner via the bun setup script). RLS policies decide *which
-- rows* nucleus_services / authenticated can see, but Postgres still
-- requires table-level GRANTs before the policies are even consulted.

GRANT USAGE ON SCHEMA public TO nucleus_services, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
  TO nucleus_services;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
  TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public
  TO nucleus_services, authenticated;

-- Anything created later (e.g. by future migrations) inherits these.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nucleus_services;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO nucleus_services, authenticated;
