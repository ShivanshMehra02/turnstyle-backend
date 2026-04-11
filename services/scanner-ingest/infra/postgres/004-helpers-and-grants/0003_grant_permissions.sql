-- Phase 004.3: schema/sequence grants.
--
-- The per-table GRANT for SELECT/INSERT/UPDATE/DELETE is emitted by
-- app/sql/rls.py inside the alembic upgrade. This file handles the
-- bits alembic doesn't: schema USAGE and sequence privileges (so
-- DEFAULT-uuid columns and any future serial columns work under the
-- nucleus_services / authenticated roles).

GRANT USAGE ON SCHEMA public TO nucleus_services, authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public
  TO nucleus_services, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES
  TO nucleus_services, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES
  TO nucleus_services, authenticated;
