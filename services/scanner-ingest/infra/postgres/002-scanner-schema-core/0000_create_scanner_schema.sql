-- Phase 002.0: extensions + auth schema.
--
-- Runs against the scanner-ingest database BEFORE alembic. The alembic
-- revision references auth.get_tenant_id() / auth.get_user_id() /
-- auth.user_tenant_ids() in the RLS policies it creates, so the auth
-- schema and a stub for user_tenant_ids must exist before alembic
-- upgrade head runs. The function bodies are filled in by 0001.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO nucleus_services, authenticated;
