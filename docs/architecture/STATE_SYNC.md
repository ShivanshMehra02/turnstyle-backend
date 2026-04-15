# Tenant and Identity State Sync

`identity-core` is the authoritative source of truth for tenants, users, memberships, and buyers. Every other service that needs to know about these entities holds a **projection** — a local read-only copy kept in step by a push-based sync protocol with a periodic pull-based reconciliation as a safety net.

This document explains the shape of that protocol and the reasoning behind the sequential push order, the idempotent upsert-on-version rule, and why `support-core` has to go first in the bootstrap chain.

## Why projections and not shared reads

Every service needs to know which tenants exist (for RLS), which users are members of which tenants (for authorization), and which buyers exist (for ticket ownership and support). The obvious alternative is to have each service query `identity-core` on every request. We rejected that for two reasons: it makes `identity-core` the latency and availability bottleneck for every request in the system, and it makes request-path authorization depend on a synchronous cross-service call that cannot usefully degrade. Projections trade a small amount of staleness for a lot of isolation.

## The push protocol

When `identity-core` mutates a tenant, user, membership, or buyer, it sends a `Sync*` RPC to each downstream that holds a projection, via `TenantSyncService` (see `sync.proto`). Every entity carries a monotonic `version`. Receivers implement a single rule:

> Upsert iff the incoming `version` is strictly greater than the locally-stored version for this entity. Equal or lower is a no-op that still returns OK.

That rule is what makes the protocol idempotent. A duplicate delivery — whether from the retry queue, from pull-based reconciliation, or from a hand-run backfill — is a harmless no-op. Receivers do not need to track delivery ids; `(entity_id, version)` is the only state that matters.

## Retries and the dead-letter path

Every push is wrapped in a BullMQ retry queue on `identity-core`. On failure, the tenant or entity stays in a non-active state locally until the chain completes. After N retries, `identity-core` files a ticket in `support-core` with category `TENANT_PROVISIONING_FAILURE` and a human takes over. This is why the order of the chain matters — see below.

## The sequential push chain on tenant create

Tenant creation is a chain, not a fan-out. Order matters, and the order is locked:

1. `identity-core` writes locally. The new tenant is `PENDING`.
2. → `support-core.SyncTenant`
3. → `box-office.SyncTenant`
4. → `fulfillment-core.SyncTenant`
5. → `scanner-ingest.SyncTenant`
6. `identity-core` flips the tenant to `ACTIVE` and re-runs the chain with the new version so every downstream observes the active status.

The obvious question is: why sequential, when fan-out would be faster? Two reasons.

First, this is not a production platform under real tenant-creation load; it is an interview codebase where correctness and readability dominate throughput. A fan-out would add concurrent-write complexity with no payoff.

Second, sequentiality makes the failure story sharp: if step N fails, every step < N has succeeded and every step > N has not yet been attempted. There is no "two downstreams diverged from each other" state to reason about.

## Chain ordering reference

The order is defined in `services/identity-core/src/db/queries/sync-job.queries.ts`
as `SYNC_CHAIN`:

```
1. support-core      — dead-letter ticket destination; must exist first
2. box-office        — order catalog projections
3. fulfillment-core  — holds/tickets projections
4. scanner-ingest    — ticket scan projections
```

Do not reorder without updating:
- `services/identity-core/src/db/queries/sync-job.queries.ts` (SYNC_CHAIN constant)
- `services/identity-core/src/workers/sync/tenant-provisioning.worker.ts` (the loop)
- `tests/e2e/scenarios/tenant-bootstrap.test.ts` (expects this order)

Venue sync uses a subset chain (`VENUE_SYNC_CHAIN`): support-core,
box-office, scanner-ingest. fulfillment-core is excluded because it
does not hold venue projections — it sources venue data from box-office
at query time.

## Why `support-core` is first

`support-core` must be the first downstream in the chain because it is the dead-letter destination for every other downstream's failures. If `box-office.SyncTenant` fails and we want to file a `TENANT_PROVISIONING_FAILURE` ticket, `support-core` already has to know about the tenant — otherwise ticket filing itself fails and we have nothing to catch the fall. Putting `support-core` first makes it the foundation under the rest of the chain: once that step succeeds, every subsequent failure has a recoverable end state.

## Pull-based reconciliation

Every downstream runs an hourly job that calls `identity-core.ListTenantsModifiedSince(last_successful_sync_at)` and applies any tenants it missed. This is not the primary path — it is a safety net for pushes lost to transient failures that exceeded the push retry policy. The same `version`-based upsert rule applies, so reconciliation is safe to run alongside or instead of the push chain.

## Users, memberships, and buyers

The same mechanism applies. `SyncUser`, `SyncMembership`, and `SyncBuyer` carry their own `version` fields and follow the same idempotency rule. Buyers are platform-global — they carry no `tenant_id` — but the protocol is otherwise identical.

Memberships have one extra subtlety: a membership references both a user and a tenant, and it is possible for the membership sync to arrive before its parent user or tenant does. Receivers handle this by returning `PARENT_MISSING` in the `SyncAck.outcome`. `identity-core`'s retry queue treats this as a transient failure and retries after a backoff. In practice the chain order makes this rare.
