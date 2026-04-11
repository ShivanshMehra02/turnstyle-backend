-- 02-databases.sql
--
-- Creates the seven databases the platform expects. Six platform
-- databases owned by nucleus_owner, plus the vendor-isolated
-- auth_gateway database owned by auth_gateway_owner.
--
-- CREATE DATABASE cannot be wrapped in a transaction or a DO block,
-- so we use \gexec from the pg_database catalog. Re-running this
-- script is a no-op for databases that already exist.

SELECT format('CREATE DATABASE %I OWNER %I', d.name, d.owner)
FROM (VALUES
  ('identity_core',     'nucleus_owner'),
  ('box_office',        'nucleus_owner'),
  ('support_core',      'nucleus_owner'),
  ('fulfillment_core',  'nucleus_owner'),
  ('payment_gateway',   'nucleus_owner'),
  ('scanner_ingest',    'nucleus_owner'),
  ('auth_gateway',      'auth_gateway_owner')
) AS d(name, owner)
WHERE NOT EXISTS (
  SELECT 1 FROM pg_database WHERE datname = d.name
)
\gexec

-- Connection grants. Per-table privileges live in 03-schema-core.sql
-- (for the platform DBs) and inside the auth-gateway service's own
-- migrations (for auth_gateway). Here we just open the door.
GRANT CONNECT ON DATABASE identity_core    TO nucleus_services, authenticated;
GRANT CONNECT ON DATABASE box_office       TO nucleus_services, authenticated;
GRANT CONNECT ON DATABASE support_core     TO nucleus_services, authenticated;
GRANT CONNECT ON DATABASE fulfillment_core TO nucleus_services, authenticated;
GRANT CONNECT ON DATABASE payment_gateway  TO nucleus_services, authenticated;
GRANT CONNECT ON DATABASE scanner_ingest   TO nucleus_services, authenticated;

-- The platform roles get NO grant on auth_gateway. If a service
-- accidentally points at it, login fails fast.
GRANT CONNECT ON DATABASE auth_gateway TO auth_gateway_app;
