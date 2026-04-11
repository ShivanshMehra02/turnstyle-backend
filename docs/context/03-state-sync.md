# State sync (tenant/user/buyer/membership push chain)

Identity-core is the authoritative source for tenants, users,
memberships, and buyers. Every other service holds a **local
projection** of the slice it cares about. Sync is push-based with a
pull-based reconciliation safety net.

## The chain (in order)
```
identity-core
  → support-core            (FIRST — bootstrapping fallback)
  → box-office
  → fulfillment-core
  → scanner-ingest          (Python, cross-language gRPC)
```

**Why support-core is first**: if any later step in the chain fails,
the sync worker files a ticket via support-core. Support-core MUST
already know the tenant exists for that ticket to land. Putting it
first means even a botched bootstrap can produce an actionable signal.
This is documented in `SETUP.md` (gitignored) so interviewers see it
but candidates don't get spoiled.

## The proto
`turnstyle.sync.v1.TenantSyncService` — implemented by all four
downstream services. Methods:

- `SyncTenant(Tenant)` — upsert by id, ignore if `incoming.version <= local.version`.
- `SyncUser(User)` — same.
- `SyncMembership(Membership)` — same; can also revoke (revoked_at set).
- `SyncBuyer(Buyer)` — global, no tenant scoping. Same version contract.

Every method is **idempotent on (entity_id, version)**. Receivers MUST
NOT throw on a stale version — they should return success and a no-op.

## The job table
`identity-core.tenant_sync_jobs` (already in schema). Columns:
- `tenant_id`, `tenant_version` — what we're syncing.
- `target_service` — one of the 4 downstream service names.
- `chain_position` — 0..3, in order of the chain above.
- `status` — pending | in_progress | succeeded | failed | dead.
- `attempt_count`, `next_attempt_at`, `last_error`.
- `failure_ticket_id` — set when we file a support ticket after N retries.

## The flow
1. `IdentityService.CreateTenant` writes `tenants` row, status=`pending`.
2. Inserts 4 `tenant_sync_jobs` rows, one per chain position.
3. BullMQ worker picks up jobs in chain_position order.
4. Each job calls the corresponding `SyncTenant` RPC. Success → mark
   succeeded, advance to next chain position.
5. Failure → exponential backoff via `next_attempt_at`. After N retries,
   mark `dead` and file a `TENANT_PROVISIONING_FAILURE` ticket via
   support-core. Store the ticket id in `failure_ticket_id`.
6. When all 4 jobs are succeeded, flip tenant status to `active`. Then
   re-run the chain for SyncUser/SyncMembership for any pre-staged users.

## The pull-based safety net
Hourly cron job in identity-core calls itself:
`IdentityService.ListTenantsModifiedSince(timestamp)` and pushes any
tenant whose `version > local_projection.version` in any downstream.
This catches missed pushes (network blip, restart between commit and
enqueue, etc.).

## What candidates miss
- That **support-core is first on purpose** for bootstrapping. They
  usually put it last.
- That receivers must be idempotent on `(id, version)`. They write
  "INSERT ... ON CONFLICT DO UPDATE" without the version guard.
- That `tenant_sync_jobs` are per-(tenant, target_service), not per-tenant
  with an array of services. The per-target row gives you per-target
  retry state.

## What you (Claude Code) need to build
1. The BullMQ queue + worker in identity-core under `src/workers/sync/`.
2. The `TenantSyncService` server impl in EACH downstream service
   (the proto stubs already exist; the handlers call into a local
   "upsert if newer" repo method).
3. The cross-language piece: scanner-ingest's `TenantSyncService`
   handler is Python. Use `grpcio` + the same proto compiled to Python.
   The version-guard logic is identical.
4. The hourly reconciliation job. Single cron, calls
   `ListTenantsModifiedSince(now - 2h)` and re-fans-out to anything stale.
