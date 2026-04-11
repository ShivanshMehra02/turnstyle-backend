-- Phase 5: optional demo data. Idempotent via ON CONFLICT DO NOTHING.
-- Safe to run repeatedly. Skipped silently in production by db:setup:no-seed.

INSERT INTO tenants (id, name, status, version)
VALUES ('00000000-0000-0000-0000-000000000001', 'Demo Organizer', 'active', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO users (id, tenant_id, email, name, auth_id, role, version)
VALUES (
  '00000000-0000-0000-0000-000000000010',
  '00000000-0000-0000-0000-000000000001',
  'agent@demo.local',
  'Demo Agent',
  'auth|demo-agent',
  'agent',
  1
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO tickets (
  id, tenant_id, public_id, category, severity, status, title, description,
  filed_by_kind, filed_by_user_id, version
)
VALUES (
  '00000000-0000-0000-0000-000000000100',
  '00000000-0000-0000-0000-000000000001',
  'T-000001',
  'manual_review',
  'normal',
  'open',
  'Sample manual review ticket',
  'Seeded for local development.',
  'user',
  '00000000-0000-0000-0000-000000000010',
  1
)
ON CONFLICT (id) DO NOTHING;
