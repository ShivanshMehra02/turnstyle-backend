-- payment-gateway has no RLS (vendor boundary, no tenant concept) but we
-- still create nucleus_owner for migration parity with other Bun services.
-- See backend/docs/architecture/RLS.md and the payment-gateway README.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nucleus_owner') THEN
    CREATE ROLE nucleus_owner LOGIN PASSWORD 'nucleus_owner_dev';
  END IF;
END
$$;
GRANT nucleus_owner TO CURRENT_USER;
