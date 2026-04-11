-- Post-migration grants. Drizzle's migration creates the tables but does
-- not GRANT them to anyone. We hand full table privileges to nucleus_owner
-- (the role the service connects as). nucleus_services exists only so the
-- system_access RLS policies can resolve their target role; it intentionally
-- gets no grants.
GRANT USAGE ON SCHEMA public TO nucleus_owner;
GRANT ALL ON ALL TABLES IN SCHEMA public TO nucleus_owner;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO nucleus_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO nucleus_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO nucleus_owner;
