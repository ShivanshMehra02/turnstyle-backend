-- Demo seed data. Runs as nucleus_owner so RLS policies are bypassed.
--
-- One tenant ("Acme Concerts"), one venue, two sections, one event, two
-- tiers, one section mapping, one buyer. Enough for the round-1 saga
-- walkthrough to have something to point at.

INSERT INTO tenants (id, name, status, version)
VALUES ('11111111-1111-1111-1111-111111111111', 'Acme Concerts', 'active', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO venues (id, slug, name, city, country, timezone)
VALUES ('22222222-2222-2222-2222-222222222222', 'acme-arena', 'Acme Arena', 'San Francisco', 'US', 'America/Los_Angeles')
ON CONFLICT (id) DO NOTHING;

INSERT INTO sections (id, venue_id, name, kind, capacity)
VALUES
  ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'Floor', 'reserved', '100'),
  ('33333333-3333-3333-3333-333333333334', '22222222-2222-2222-2222-222222222222', 'GA Pit', 'ga', '500')
ON CONFLICT (id) DO NOTHING;

INSERT INTO buyers (id, email, display_name, auth_id, version)
VALUES ('44444444-4444-4444-4444-444444444444', 'buyer@example.com', 'Demo Buyer', 'auth0|demo', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO events (id, tenant_id, venue_id, slug, name, status, starts_at, ends_at, currency)
VALUES (
  '55555555-5555-5555-5555-555555555555',
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222',
  'demo-show',
  'Demo Show',
  'on_sale',
  now() + interval '30 days',
  now() + interval '30 days 3 hours',
  'USD'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO event_tiers (id, tenant_id, event_id, name, kind, price_cents, ga_capacity, sort_order)
VALUES
  ('66666666-6666-6666-6666-666666666666', '11111111-1111-1111-1111-111111111111', '55555555-5555-5555-5555-555555555555', 'Floor', 'reserved', 10000, NULL, 0),
  ('66666666-6666-6666-6666-666666666667', '11111111-1111-1111-1111-111111111111', '55555555-5555-5555-5555-555555555555', 'GA',    'ga',       5000,  500,  1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO event_tier_sections (tenant_id, event_id, tier_id, section_id)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  '55555555-5555-5555-5555-555555555555',
  '66666666-6666-6666-6666-666666666666',
  '33333333-3333-3333-3333-333333333333'
)
ON CONFLICT DO NOTHING;
