# support-core

Support tickets, audit log, SLA enforcement, and the system-of-last-resort for failures elsewhere in the platform.

## Responsibilities

* Own `tickets`, `ticket_events` (the audit log), `ticket_comments`, and SLA timers.
* Expose `SupportService` (gRPC) for filing, reading, updating, assigning, and commenting on tickets, plus listing events for audit.
* Run the SLA worker that escalates overdue tickets.
* Receive `TenantSyncService` pushes from `identity-core`.
* Be the fallback destination for system failures: `REFUND_FAILURE` from `box-office`, `PAYMENT_STUCK` and `MANUAL_REVIEW` from the order-saga recovery worker, `TENANT_PROVISIONING_FAILURE` from `identity-core`, and generic `DATA_CORRECTION` from anywhere.

## Why this service is first in the state-sync bootstrap chain

Because it is the dead-letter destination for every other service's failures. If a later step in the chain fails, `identity-core` needs to file a ticket in `support-core` — which it can only do if `support-core` already knows about the tenant. Putting `support-core` first makes it the foundation under the rest of the chain. See `backend/docs/architecture/STATE_SYNC.md`.

## Stack

**Bun + TypeScript, Hono, Drizzle ORM.** gRPC server for both `SupportService` and the `TenantSyncService` receiver. Hono hosts a thin REST surface for the `admin-ui` agent console. BullMQ worker for SLA escalation, running under Bun.

Tests: **`bun:test`** plus Hono's `app.request(...)` test harness.

Pairs with `box-office` as the Drizzle half of the repo. The audit-log shape (`ticket_events`, immutable, append-only, wide rows) is exactly what Drizzle's schema-first style was designed for. See `backend/docs/architecture/STACKS.md`.

## Database setup

Drizzle phased pipeline under `infra/postgres/`, same shape as box-office: five scripts under `src/db/setup/` run in order via `bun db:setup`. Because support-core is first in the state-sync bootstrap chain, its admin-tenant seed is the earliest one to run across the whole repo during full-system bring-up. See `backend/docs/architecture/DB_SETUP.md` and `backend/docs/architecture/RLS.md`.

## Proto files

* `proto/server/support.proto` — `SupportService`, owned here.
* `proto/server/sync.proto` — `TenantSyncService` receiver contract.
* `proto/common/common.proto` — shared primitives.
