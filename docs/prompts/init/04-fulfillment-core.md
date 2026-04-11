# Agent prompt — fulfillment-core

**Read `docs/prompts/00-shared-preamble.md` first, then
`docs/context/02-order-saga.md`. Fulfillment-core owns the hold/issue
primitives that the saga calls into. You are downstream of box-office
and upstream of scanner-ingest. Your RPCs MUST be idempotent — the
saga depends on it for crash recovery.**

You own `services/fulfillment-core/`. This service owns inventory,
holds, and tickets. It knows nothing about `orders`, payments, or
event catalogs — those are box-office's problem. It knows nothing
about tenants beyond the projection it receives from the sync chain.

## Context specific to this service

- **Reserved vs GA branch** lives HERE. `ReserveHolds` takes a
  `HoldItem` with either `seat_ids` (reserved) or `ga_quantity` (GA).
  The implementation must route correctly based on the tier's
  `kind` column. This is the round-1 candidate trap — candidates
  are expected to notice the branch and reason about it. Comment
  the branch AGGRESSIVELY.
- **Every mutating RPC returns `was_already_*`.** This is the
  contract with box-office's crash-recovery logic. Replay with the
  same idempotency key returns the stored response and sets
  `was_already_reserved=true` / `was_already_confirmed=true` / etc.
  Replay with a different key but the same effect also returns
  `was_already_*` based on observable state (e.g. seat already
  issued).
- **Single-writer rule.** Only fulfillment-core writes `holds`,
  `hold_items`, `event_seats`, `tickets`, `event_tier_inventory`.
  Box-office reads nothing from here — it calls RPCs.
- **Tenant projections**: `tenants`, `buyers`. Read-only, synced from
  identity-core.
- **Event inventory lifecycle**: box-office calls
  `UpsertEventInventory` at event publish time with the venue's
  sections + tier definitions. Fulfillment expands this into
  `event_inventory` + `event_tier_inventory` + `event_seats` rows.
  Subsequent upserts bump the version and are idempotent.

## What's already there

Sequelize models for all 9 tables, per-table migrations with RLS,
`npm install` already run. Service logic and gRPC handlers are stubs.

## What to build

1. **gRPC server** — `FulfillmentService` implementing every method
   in `turnstyle.fulfillment.v1`:
   - `UpsertEventInventory` — idempotent on event_id + version.
   - `ReserveHolds` — the round-1 trap. See below.
   - `ReleaseHolds` — compensator; releases seat holds and restores
     GA counters.
   - `ConfirmHolds` — flips held seats to `confirmed`, GA counters
     stay.
   - `IssueTickets` — flips confirmed seats to `issued`, creates
     `tickets` rows, generates scan codes, returns tickets with
     their `scan_code_hash`.
   - `RevokeTickets` — for partial-issue compensation.
   - `GetOrderFulfillmentState` — read-only; returns the current
     holds/tickets for an order_id (opaque to fulfillment).
   - `ListTicketsForOrder` — read-only.
   - `ValidateTicketForRedemption` — called by scanner-ingest before
     a redemption. Returns whether the ticket is valid and the
     expected scan_code_hash. Does NOT mutate.
   - `RecordRedemption` — called by scanner-ingest after a successful
     scan. Mutates ticket status to `redeemed`, sets `redeemed_at`
     and `redeemed_by_device_id`. Idempotent.

2. **`TenantSyncService`** (receiver) — `SyncTenant`, `SyncBuyer`,
   `SyncUser` (no-op), `SyncMembership` (no-op). Version-guarded.

3. **The `ReserveHolds` branch** — the round-1 trap. Pseudocode:
   ```
   for each HoldItem in request.items:
     tier = event_tier_inventory[item.tier_id]
     if tier.kind == 'reserved':
       assert item.seat_ids not empty and item.ga_quantity == 0
       SELECT ... FROM event_seats
         WHERE id = ANY(item.seat_ids) AND status='available'
         FOR UPDATE
       if count != len(item.seat_ids): return CONFLICT
       UPDATE event_seats SET status='held', hold_id=... WHERE ...
     elif tier.kind == 'ga':
       assert item.ga_quantity > 0 and item.seat_ids empty
       UPDATE event_tier_inventory
         SET ga_held = ga_held + item.ga_quantity
         WHERE id = tier.id
           AND ga_held + item.ga_quantity <= ga_capacity
         RETURNING ga_held
       if row count == 0: return CONFLICT (oversold)
     else:
       raise
   ```
   This must run inside ONE transaction. The idempotency table write
   is in the same transaction. On replay: if the hold already exists
   with the same `order_id` and `attempt_n`, return the stored
   response verbatim with `was_already_reserved=true`.

4. **Idempotency middleware** — same pattern as box-office. Every
   mutating RPC reads/writes `idempotency_keys` in the same tx as
   the write. The replay response is the ENTIRE proto response,
   serialized to JSON in the table.

5. **Ticket scan codes** — `IssueTickets` generates a random secret,
   stores `scan_code_hash = sha256(secret)` in the `tickets` row,
   and builds a signed QR payload (JWT signed by an HMAC key
   dedicated to this purpose — NOT the auth-gateway JWT key). The
   scan payload contains `{ticket_id, event_id, scan_code}`. The
   scanner submits the scan code, fulfillment hashes it, looks up
   the ticket, confirms the hash matches.

6. **Connection wrapper** — same session GUC pattern. Mandatory.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `services/reserve-holds.test.ts` — every branch: all-reserved,
  all-GA, mixed, empty request, oversold GA, one-seat-already-held
  (partial conflict), replay with same key.
- `services/issue-tickets.test.ts` — success; partial-issue
  compensator; replay.
- `services/redemption.test.ts` — `ValidateTicketForRedemption` for
  issued/revoked/already-redeemed/unknown; `RecordRedemption` happy
  + replay + race-condition ("two scanners at the same gate submit
  within 10ms").
- `services/upsert-event-inventory.test.ts` — create, update (version
  bump), downgrade (version check refuses stale).
- `idempotency.test.ts` — same patterns as box-office.
- `sync-receiver.test.ts` — SyncTenant with stale version is a
  no-op; SyncBuyer upserts correctly.

### Integration tests (`tests/integration/`)
- `reserve-confirm-issue.test.ts` — against real Postgres: call
  `UpsertEventInventory` with a mixed reserved+GA event, walk
  through `ReserveHolds` → `ConfirmHolds` → `IssueTickets`, assert
  seat statuses and GA counters at every step.
- `reserve-release.test.ts` — reserve, release, reserve the same
  seats again: assert they're available and the second reserve
  succeeds.
- `oversell-race.test.ts` — two concurrent GA reservations that
  together would exceed capacity: exactly one succeeds, the other
  gets CONFLICT. Run with 20 concurrent workers against the same
  tier to stress the lock.
- `reserved-seat-race.test.ts` — two concurrent requests for the
  same seat; exactly one wins.
- `rls.test.ts` — without `app.tenant_id` set, tenant-scoped queries
  return zero rows under `nucleus_services`. Assert the connection
  wrapper refuses to run a query that hasn't gone through
  `SET LOCAL`.

### E2E scenarios (`tests/scenario/`)
- `e2e-reservation-through-issue.test.ts` — booted against real
  box-office running a full order. Assert the fulfillment side of
  the saga at every step.
- `e2e-crash-during-issue.test.ts` — kill fulfillment mid-IssueTickets
  (after the first seat flips to `issued` but before the second).
  Restart, have box-office replay with the same key, assert the
  partial progress is honored (`was_already_issued=true` on the
  first seat) and the rest completes.
- `e2e-redemption.test.ts` — reserve-confirm-issue a ticket, then
  call `RecordRedemption` via scanner-ingest (real), assert the
  ticket is `redeemed` and `redeemed_by_device_id` is set.
- `e2e-double-scan.test.ts` — call `RecordRedemption` twice with
  the same key. Assert the second call returns
  `was_already_redeemed=true` and does not re-mutate.

## Done when

Everything in the shared preamble's "done" section passes AND the
oversell stress test runs clean at 20 concurrent workers with no
overselling.
