-- Support-core infra tables that don't belong in the Drizzle 0000 migration
-- because that one is frozen. Lives in schema-core so it runs BEFORE the
-- Drizzle migrator (which would otherwise complain about unmanaged tables).
-- Idempotent.
--
-- tenant_ticket_counters
--   Per-tenant monotonic counter that backs the public TUR-{n} ticket id.
--   Atomic INSERT … ON CONFLICT DO UPDATE … RETURNING is used in the same
--   tx as the ticket insert. This is the round-1 candidate trap: a naive
--   MAX(public_id)+1 races under concurrent FileTicket and produces gaps
--   or duplicates. Do not "optimize" this back to a select+insert.
--
-- idempotency_keys
--   {op}:{entity_id}:{attempt_n} → stored response. Mutating gRPC handlers
--   look here BEFORE doing any work; on hit they replay the stored response
--   verbatim with was_already_*=true. The spec is unambiguous: replay must
--   return the same bytes the original call returned, not a re-derived one.

CREATE TABLE IF NOT EXISTS tenant_ticket_counters (
  tenant_id  uuid PRIMARY KEY,
  next_value bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE tenant_ticket_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS counters_tenant_isolation ON tenant_ticket_counters;
CREATE POLICY counters_tenant_isolation ON tenant_ticket_counters
  FOR ALL
  TO nucleus_services
  USING (tenant_id = auth.get_tenant_id())
  WITH CHECK (tenant_id = auth.get_tenant_id());

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key           text PRIMARY KEY,
  op            text NOT NULL,
  tenant_id     uuid,
  entity_id     uuid,
  response_json jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE idempotency_keys ADD COLUMN IF NOT EXISTS request_hash TEXT;

ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;

-- Service-role only. The handler is responsible for tenant scoping at
-- lookup time (key includes tenant context); RLS just blocks cross-role
-- access entirely. authenticated never reads this table.
DROP POLICY IF EXISTS idempotency_keys_service_only ON idempotency_keys;
CREATE POLICY idempotency_keys_service_only ON idempotency_keys
  FOR ALL
  TO nucleus_services
  USING (true)
  WITH CHECK (true);
