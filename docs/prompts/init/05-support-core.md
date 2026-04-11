# Agent prompt — support-core

**Read `docs/prompts/00-shared-preamble.md` first, then
`docs/context/03-state-sync.md`. support-core is FIRST in the state
sync chain — the fallback for bootstrap failures lands here, which
means you have to be rock-solid before anyone else can fail gracefully.**

You own `services/support-core/`. This is the ticketing, SLA, and
agent-workflow service. It has two hats: (1) receiving user-filed
tickets via REST, (2) receiving automated `TENANT_PROVISIONING_FAILURE`
tickets from identity-core when the sync chain dies, plus
`MANUAL_REVIEW` tickets from box-office's saga.

## Context specific to this service

- **First in the sync chain.** When identity-core fails to push a
  tenant to box-office or anywhere downstream, it files a ticket
  here. That ticket MUST be fileable — which means support-core
  MUST already have the tenant projection. Which means support-core
  is pushed-to first in the chain. The ordering is load-bearing;
  don't touch it.
- **Audit log is first-class.** Every ticket state change lands in
  `ticket_events`. This is what candidates walk through in round 2
  when asked about reporting.
- **Public ticket IDs.** Tickets have a per-tenant `public_id` (like
  `TUR-123`) that's stable and human-memorable. Computed at insert
  time via a per-tenant counter.
- **SLA worker.** A background worker walks tickets with SLA
  deadlines and flips their severity / files alerts when they breach.

## What's already there

Drizzle schemas (tickets, ticket_comments, ticket_events, users,
buyers, tenants projection), generated SQL migration, some unit tests
(`sla.test.ts`, `version-guard.test.ts`, `mappers.test.ts`), one
integration test (`sync-receiver.spec.ts`). Handlers and workers are
stubs.

## What to build

1. **gRPC server** — `SupportService`:
   - `FileTicket` — from internal service callers (identity-core,
     box-office). Takes `{tenant_id, category, severity, title,
     description, correlation_id}`. Idempotent on `correlation_id`.
   - `GetTicket`, `UpdateTicketStatus`, `AssignTicket`, `AddComment`,
     `ListTickets`, `ListTicketEvents`.

2. **`TenantSyncService` receiver** — SyncTenant, SyncUser, SyncBuyer,
   SyncMembership. All version-guarded. **This is first in the
   chain, so it must be bulletproof: if SyncTenant fails here, the
   entire platform's tenant bootstrap fails with no fallback.**

3. **REST API** for support agents:
   - `GET /tickets`, `GET /tickets/:public_id`, `POST /tickets/:public_id/comments`,
     `POST /tickets/:public_id/assign`, `POST /tickets/:public_id/status`.

4. **SLA worker** — `src/workers/sla-sweeper.ts`. Every N minutes,
   scan tickets whose `sla_due_at < now` and current status is not
   terminal. For each: flip severity up one rung, write a
   `ticket_events` row, optionally page the on-call via a pluggable
   alerter (dev alerter just logs).

5. **Audit log writes** — every state change writes a row to
   `ticket_events` with `{ticket_id, event_type, from_status,
   to_status, actor_kind, actor_id, correlation_id, payload_json}`.
   This happens in the same transaction as the state change.

6. **Public ID generation** — a per-tenant monotonic counter. Locked
   against races via SELECT FOR UPDATE on a `tenant_ticket_counters`
   row. Add the table as a migration if it doesn't exist.

7. **Connection wrapper** — session GUC pattern.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `sla.test.ts` — EXPAND: every severity rung, every breach type,
  terminal-state exclusion.
- `version-guard.test.ts` — stale version no-op, equal version no-op,
  newer version upsert.
- `mappers.test.ts` — the proto-to-domain mappers.
- `services/ticket.service.test.ts` — file ticket happy path,
  idempotent on correlation_id, category validation, SLA due-at
  computation.
- `services/audit.test.ts` — every state change writes exactly one
  `ticket_events` row with the right fields; a failed write rolls
  back the state change.
- `workers/sla-sweeper.test.ts` — fake time, assert severity
  transitions and alerter invocations.

### Integration tests (`tests/integration/`)
- `sync-receiver.spec.ts` — EXPAND: assert that a `SyncTenant` call
  with a new tenant version is persisted; assert stale versions are
  no-ops; assert a failed upsert does NOT commit the version bump.
- `ticket-flow.test.ts` — against real Postgres: file a ticket via
  gRPC, load it via REST, add a comment, change status, assert the
  audit log is in the right order.
- `public-id.test.ts` — concurrent ticket creation for the same
  tenant: assert public IDs are monotonic with no gaps and no
  duplicates.
- `rls.test.ts` — standard RLS negative tests.

### E2E scenarios (`tests/scenario/`)
- `e2e-bootstrap-failure-ticket.test.ts` — the CRITICAL scenario.
  Real identity-core, real support-core, force box-office's
  `SyncTenant` to fail. Assert identity-core files a
  `TENANT_PROVISIONING_FAILURE` ticket with the right
  `correlation_id`, assert the ticket exists in support-core
  addressable by `public_id`, assert the tenant projection exists
  in support-core (because it was first in the chain), assert the
  ticket references `tenant_sync_jobs.id` in its payload_json.
  This is the test that validates the circular dependency is
  resolved.
- `e2e-saga-manual-review.test.ts` — real box-office saga forced
  into `support_review` via a partial IssueTickets failure; assert
  a `MANUAL_REVIEW` ticket lands with the right order reference.
- `e2e-sla-breach.test.ts` — file a ticket with a short SLA, let
  the sweeper run, assert the severity escalation and an audit log
  entry.

## Done when

Shared preamble's "done" passes AND the `e2e-bootstrap-failure-ticket`
test is green. That test is the proof that support-core's place in
the chain is correctly implemented; without it you cannot claim done.
