-- Demo seed for local dev + integration tests.
--
-- One tenant, one buyer, one device, one issued ticket. The bearer
-- token plaintext is "dev-device-token-0001"; we store its sha256 hex
-- so the JWT-or-device-bearer auth path in app/lib/auth/jwt.py can
-- resolve a tenant from the Authorization header without needing a
-- full identity-core sync.
--
-- Run as the owner role; bypasses RLS. Idempotent via ON CONFLICT.

INSERT INTO tenants (id, name, status, version)
VALUES ('00000000-0000-0000-0000-000000000001', 'Demo Tenant', 'active', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO buyers (id, email, display_name, auth_id, version)
VALUES (
  '00000000-0000-0000-0000-0000000000b1',
  'demo-buyer@example.com',
  'Demo Buyer',
  'auth|demo-buyer',
  1
)
ON CONFLICT (id) DO NOTHING;

-- sha256("dev-device-token-0001")
INSERT INTO devices (
  id, tenant_id, venue_id, label, bearer_token_hash, status
) VALUES (
  '00000000-0000-0000-0000-0000000000d1',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-0000000000a1',
  'Gate A handheld 1',
  encode(digest('dev-device-token-0001', 'sha256'), 'hex'),
  'active'
)
ON CONFLICT (id) DO NOTHING;

-- A pre-synced ticket so /scan tests don't need a fulfillment-core round
-- trip. Plaintext redemption_token: "demo-redemption-token-0001"
INSERT INTO ticket_projections (
  id, tenant_id, event_id, buyer_id, scan_code_hash, status, version
) VALUES (
  '00000000-0000-0000-0000-0000000000t1',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-0000000000e1',
  '00000000-0000-0000-0000-0000000000b1',
  encode(digest('demo-redemption-token-0001', 'sha256'), 'hex'),
  'issued',
  1
)
ON CONFLICT (id) DO NOTHING;
