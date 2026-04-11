-- Bootstrap helper for the payment-webhook inbox processor.
--
-- Problem: when a payment-gateway webhook arrives, we know the payment
-- intent id but NOT the tenant. The inbox row is inserted with
-- tenant_id = NULL (the receiver runs as nucleus_services with no
-- tenant GUC set). To advance the saga we have to learn the tenant.
--
-- Doing that would require either (a) running as nucleus_owner in app
-- code (forbidden by docs/context/04-rls-and-roles.md — owner is for
-- migrations only) or (b) loosening the orders RLS policy. We do
-- neither: this SECURITY DEFINER function returns ONLY the tenant_id
-- and order_id for a given intent id, runs as the function owner
-- (nucleus_owner) so RLS is bypassed for this read alone, and is
-- granted to nucleus_services.
--
-- The inbox processor calls this once, populates inbox.tenant_id, then
-- runs the rest of the saga step under a normal withTenant transaction
-- so every subsequent read/write is RLS-checked.
--
-- This is the ONE allowed RLS-bypass in box-office app code; it is
-- audited via comment + the function's narrow signature (cannot leak
-- non-routing fields).

CREATE OR REPLACE FUNCTION auth.find_order_tenant_by_intent(p_intent_id text)
RETURNS TABLE (order_id uuid, tenant_id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id FROM orders
   WHERE payment_intent_id = p_intent_id
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION auth.find_order_tenant_by_intent(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.find_order_tenant_by_intent(text) TO nucleus_services;

-- Cross-tenant sweep for the hold-expiry worker. Returns (order_id,
-- tenant_id) pairs only — the worker then opens a per-tenant tx to do
-- the actual state transition + ReleaseHolds RPC under proper RLS.
--
-- Same design constraint as find_order_tenant_by_intent: the worker has
-- no tenant context yet, can't legally read across tenants under RLS,
-- but is allowed to learn routing info via this narrowly-scoped helper.
CREATE OR REPLACE FUNCTION auth.find_expired_holds(p_limit int)
RETURNS TABLE (order_id uuid, tenant_id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id FROM orders
   WHERE status = 'awaiting_payment'
     AND holds_expire_at IS NOT NULL
     AND holds_expire_at < now()
   LIMIT p_limit
$$;

REVOKE ALL ON FUNCTION auth.find_expired_holds(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.find_expired_holds(int) TO nucleus_services;
