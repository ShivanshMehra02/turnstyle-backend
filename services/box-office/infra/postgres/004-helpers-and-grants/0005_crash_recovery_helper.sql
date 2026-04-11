-- Cross-tenant sweep for the crash-recovery worker. Returns (order_id,
-- tenant_id, status, payment_intent_id) tuples for orders that have
-- been stuck in a non-terminal saga state past a grace window without
-- making forward progress (updated_at < now() - interval).
--
-- Same design constraint as auth.find_expired_holds and
-- auth.find_order_tenant_by_intent (see 0004_intent_lookup_helper.sql):
-- the worker has no tenant context yet, can't legally read across
-- tenants under RLS, but is allowed to learn routing info via this
-- narrowly-scoped SECURITY DEFINER helper. Once the worker has a
-- (tenant_id, order_id) it opens a per-tenant withTenant tx for the
-- actual saga step under proper RLS.
--
-- The set of states this scans is the two states that should never
-- naturally persist for more than a few hundred milliseconds:
--   - pending           (between createOrder and submit())
--   - payment_succeeded (between the webhook and advanceToIssued)
-- Anything past p_grace_seconds in those states is, by definition, a
-- crashed saga step. The hold-expiry worker handles awaiting_payment
-- separately via holds_expire_at, so we deliberately do NOT scan it
-- here — that would race with the hold-expiry sweep.
--
-- Terminal states (issued, payment_failed, failed_post_payment,
-- refunded) are excluded — the saga should never wake them up.
--
-- p_grace_seconds is the minimum staleness; the worker passes 60 by
-- default and integration tests pass 0 to force every row to qualify.
-- p_limit caps the result so a partial outage doesn't fan out a
-- thundering herd of recovery jobs.

CREATE OR REPLACE FUNCTION auth.find_stuck_orders(p_limit int, p_grace_seconds int)
RETURNS TABLE (
  order_id uuid,
  tenant_id uuid,
  status text,
  payment_intent_id text,
  last_saga_attempt int
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id, status, payment_intent_id, last_saga_attempt
    FROM orders
   WHERE status IN ('pending', 'payment_succeeded')
     AND updated_at < now() - (p_grace_seconds || ' seconds')::interval
   ORDER BY updated_at ASC
   LIMIT p_limit
$$;

REVOKE ALL ON FUNCTION auth.find_stuck_orders(int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.find_stuck_orders(int, int) TO nucleus_services;

-- Companion helper for the payment-poller worker. The poller's job is
-- the "what if the gateway never sent us a webhook?" fallback: it
-- watches awaiting_payment orders that already have an intent id set
-- and asks payment-gateway directly for the intent status. The
-- hold-expiry worker watches the same state but via holds_expire_at,
-- so the two workers don't race — they're filtering on different
-- columns.
--
-- This helper exists so the worker doesn't need to SET LOCAL ROLE
-- nucleus_owner (the round-1 RLS-bypass trap); it returns ONLY the
-- routing fields and the worker re-enters under withTenant for the
-- inbox insert.
CREATE OR REPLACE FUNCTION auth.find_orders_awaiting_payment_poll(
  p_limit int,
  p_grace_seconds int
)
RETURNS TABLE (
  order_id uuid,
  tenant_id uuid,
  payment_intent_id text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id, payment_intent_id
    FROM orders
   WHERE status = 'awaiting_payment'
     AND payment_intent_id IS NOT NULL
     AND updated_at < now() - (p_grace_seconds || ' seconds')::interval
   ORDER BY updated_at ASC
   LIMIT p_limit
$$;

REVOKE ALL ON FUNCTION auth.find_orders_awaiting_payment_poll(int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.find_orders_awaiting_payment_poll(int, int) TO nucleus_services;
