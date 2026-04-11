-- Phase 4: post-migration grants. Runs after Drizzle migrations so all the
-- tables exist. Idempotent — re-running is a no-op.

-- Schema usage.
GRANT USAGE ON SCHEMA public TO nucleus_services, authenticated;

-- nucleus_services: full DML on every public table. RLS policies enforce
-- tenant isolation; grants are necessary but not sufficient.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nucleus_services;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nucleus_services;

-- authenticated: read-only on the tenant-scoped projection + tickets surface.
-- Buyers is global and not exposed to authenticated; adjust if the admin UI
-- ever needs it.
GRANT SELECT ON tenants, users, tickets, ticket_comments, ticket_events TO authenticated;
GRANT INSERT, UPDATE ON tickets, ticket_comments, ticket_events TO authenticated;

-- Sequences (drizzle uses gen_random_uuid, but bigint version columns may
-- gain serial siblings later — pre-grant defensively).
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nucleus_services;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO nucleus_services;
