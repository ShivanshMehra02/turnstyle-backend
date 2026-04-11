-- Phase 004.2: RLS transitive helpers.
--
-- Other Turnstyle services use this slot for materialised role helpers
-- (e.g. memberships -> tenant_ids). Scanner-ingest has no such
-- transitive lookups: every tenant-scoped read is keyed off
-- app.tenant_id directly via the nucleus_services role. Intentionally
-- empty so the make db-setup pipeline stays uniform across services.
SELECT 1;
