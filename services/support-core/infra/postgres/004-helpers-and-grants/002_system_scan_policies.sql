-- 002_system_scan_policies.sql
--
-- Permissive SELECT-only policies that let the SLA sweeper scan tickets
-- across all tenants WITHOUT switching to nucleus_owner. The post-bootstrap
-- preamble (docs/prompts/post-bootstrap/00-shared-preamble.md) is
-- unambiguous: services run as nucleus_services in production. Issuing
-- `SET LOCAL ROLE nucleus_owner` from a nucleus_services connection raises
-- `permission denied to set role`. The previous round-1 fix was to flip
-- the runtime back to nucleus_owner, which is the candidate trap the
-- preamble warns against.
--
-- The right shape: keep the per-tenant policies as the default (everything
-- still requires app.tenant_id), and add a SELECT-only opt-in keyed on a
-- session GUC that the SLA worker sets explicitly inside its
-- transaction:
--
--     SELECT set_config('app.system_scan', '1', true);
--
-- Permissive policies are OR'd in Postgres, so adding the system-scan
-- policy widens visibility for SELECT only, while leaving the per-tenant
-- WITH CHECK clauses in place for INSERT/UPDATE/DELETE. The SLA worker
-- writes its event/severity bumps under withRequestContext per tenant,
-- so writes still go through tenant-bound RLS.
--
-- Lives in phase-004 (post-Drizzle) so the tables it ALTERs already exist.
-- Idempotent: re-running drops + recreates each policy. The DO blocks with
-- information_schema guards are belt-and-braces in case this file ever
-- runs against a half-migrated database (e.g., in CI before the migrator
-- finishes).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'tickets') THEN
    DROP POLICY IF EXISTS tickets_system_scan ON tickets;
    CREATE POLICY tickets_system_scan ON tickets
      AS PERMISSIVE
      FOR SELECT
      TO nucleus_services
      USING (current_setting('app.system_scan', true) = '1');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'ticket_events') THEN
    DROP POLICY IF EXISTS ticket_events_system_scan ON ticket_events;
    CREATE POLICY ticket_events_system_scan ON ticket_events
      AS PERMISSIVE
      FOR SELECT
      TO nucleus_services
      USING (current_setting('app.system_scan', true) = '1');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'ticket_comments') THEN
    DROP POLICY IF EXISTS ticket_comments_system_scan ON ticket_comments;
    CREATE POLICY ticket_comments_system_scan ON ticket_comments
      AS PERMISSIVE
      FOR SELECT
      TO nucleus_services
      USING (current_setting('app.system_scan', true) = '1');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'tenant_ticket_counters') THEN
    DROP POLICY IF EXISTS tenant_ticket_counters_system_scan ON tenant_ticket_counters;
    CREATE POLICY tenant_ticket_counters_system_scan ON tenant_ticket_counters
      AS PERMISSIVE
      FOR SELECT
      TO nucleus_services
      USING (current_setting('app.system_scan', true) = '1');
  END IF;

  -- Users + tenants need a SELECT-only widening too: SyncUser arrives
  -- before its tenant binding is known to the receiver, so the receiver
  -- has to look up the user's existing tenant (from a prior
  -- SyncMembership) without `app.tenant_id` being set. Cross-tenant
  -- SELECT only — writes still happen under withTenantBoundSystemContext.
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'users') THEN
    DROP POLICY IF EXISTS users_system_scan ON users;
    CREATE POLICY users_system_scan ON users
      AS PERMISSIVE
      FOR SELECT
      TO nucleus_services
      USING (current_setting('app.system_scan', true) = '1');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'tenants') THEN
    DROP POLICY IF EXISTS tenants_system_scan ON tenants;
    CREATE POLICY tenants_system_scan ON tenants
      AS PERMISSIVE
      FOR SELECT
      TO nucleus_services
      USING (current_setting('app.system_scan', true) = '1');
  END IF;
END
$$;
