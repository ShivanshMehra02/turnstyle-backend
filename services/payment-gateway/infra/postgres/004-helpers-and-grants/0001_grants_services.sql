-- Runtime role grants. Application code connects via the pool and
-- `SET LOCAL ROLE nucleus_services` per-transaction. The role needs
-- table privileges for that to work — Drizzle's CREATE POLICY only
-- handles the RLS predicate, not the underlying GRANT.
GRANT USAGE ON SCHEMA public TO nucleus_services;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nucleus_services;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nucleus_services;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nucleus_services;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO nucleus_services;
