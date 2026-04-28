# Event reschedule & scan window — what changed and why

This document explains the event reschedule feature how we update event dates (and optionally the venue), keep fulfillment inventory in sync, allow a refund window after a reschedule, and enable scanner apps to reject scans outside the event time without depending on other services.


---

## What problem we were solving

Running events sometimes needs a **new schedule** (or venue) after tickets are already sold. We needed a **safe, ordered flow**:

1. Update **fulfillment** first (inventory, seat validity, optional revokes when the venue changes).
2. Then update **box-office** (event row, issued orders, reschedule record, background jobs).
3. Push **ticket projections** to **scanner-ingest** so each ticket “knows” the event time range for **local gate checks**.

Without this, schedules could diverge between systems, or scanners would not know when an event is supposed to start/end.

---

## What we built (at a glance)

| Piece | Role |
| ----- | ---- |
| **gRPC contracts** | `ApplyEventReschedule`, richer `UpsertEventInventory`, richer `TicketProjection` (event times + venue). |
| **Fulfillment-core** | One place that applies inventory + ticket changes for a reschedule; sync pushes schedule to scanners. |
| **Box-office** | Admin API to reschedule, DB tables/columns for reschedule state and refund cutoff, workers to notify/finalize later, saga blocks refunds after the window. |
| **Scanner-ingest** | Store schedule on each ticket projection; `/v1/scans` can reject “too early” or “too late” scans. |
| **Dev seed** | Wider demo event window so local scans and e2e stay inside the event window. |

---

## Where we changed things (files and roles)

Paths are under `turnstyle-backend/` unless noted.

### Contracts (protobuf)

- **`services/fulfillment-core/proto/server/fulfillment.proto`** — `ApplyEventReschedule` RPC; `UpsertEventInventory` gains optional `starts_at` / `ends_at`; request/response messages for apply.
- **`services/box-office/proto/client/fulfillment.proto`** — Same client copy of fulfillment methods (box-office speaks to fulfillment over gRPC).
- **`services/*/proto/server/sync.proto`** (fulfillment-core, box-office, scanner-ingest, support-core) — `TicketProjection` gains `event_starts_at`, `event_ends_at`, `event_venue_id` so sync payloads carry schedule + venue for scanners and other readers.

**Why:** One shared contract so every service agrees on field names and meanings.

### Fulfillment-core

- **`src/db/queries/apply-event-reschedule.ts`** — Transactional apply: update event inventory version/times/venue, optionally revoke tickets in invalid sections when the venue moves, version guards.
- **`src/db/queries/tickets.ts`** (and related) — Helpers such as listing/revoking tickets for an event where needed for reschedule logic.
- **`src/grpc/service/fulfillment.service.ts`** — Wires `ApplyEventReschedule` and passes `starts_at`/`ends_at` into `UpsertEventInventory`; maps proto timestamps.
- **`src/grpc/clients/scanner-sync.ts`** — When syncing tickets, includes `event_starts_at`, `event_ends_at`, `event_venue_id` on outbound ticket projections.
- **`tests/mocks/fulfillment-core.grpc.*.ts`** — Mock gRPC implementations include the new RPC for tests.

**Why:** Fulfillment owns **seat-level truth** for holds and issued tickets; it must apply first so downstream state matches inventory.

### Box-office

- **`infra/postgres/003-drizzle/0006_event_reschedule.sql`** (+ journal under `infra/postgres/003-drizzle/meta/`) — Migration: `event_reschedules` table; **`orders.reschedule_pending_until`**; **`tenants.reschedule_refund_window_hours`** (or equivalent columns from migration).
- **`src/db/schema/eventReschedules.ts`**, **`src/db/schema/orders.ts`**, **`src/db/schema/tenants.ts`**, **`src/db/schema/index.ts`** — Drizzle schema matching the migration.
- **`src/grpc/clients/fulfillment.ts`** — Client methods: `applyEventReschedule`; `upsertEventInventory` sends optional starts/ends.
- **`src/http/routes/adminEvents.ts`** — **`POST …/events/:eventId/reschedule`** (idempotent): validates input → calls fulfillment apply → writes box-office rows → sets **`reschedule_pending_until`** on issued orders → enqueues jobs.
- **`src/http/app.ts`**, **`src/index.ts`** — `AppDeps` includes optional **`queues`**; passed into admin routes so reschedule can enqueue.
- **`src/workers/queues.ts`** — Queue names for reschedule notify/finalize.
- **`src/workers/reschedule-notify.worker.ts`**, **`src/workers/reschedule-finalize.worker.ts`**, **`src/workers/index.ts`** — Process notify (e.g. “would email” stub) and finalize (e.g. clear pending state after the window).
- **`src/sagas/orchestrator.ts`** — **`requestRefund`** (or equivalent path) **rejects** refund requests when past **`reschedulePendingUntil`** if set.
- **`src/http/routes/test-fixtures.ts`** — Fixture `upsertEventInventory` includes event times for consistency.
- **`proto/client/fulfillment.proto`** — Listed above.

**Why:** Box-office owns **orders and staff APIs**; it records **why** a reschedule happened, **when** refunds must stop, and **async follow-up** without blocking the HTTP response.

### Scanner-ingest (Python)

- **`infra/postgres/003-alembic/versions/20260428_0003_ticket_projection_event_schedule.py`** — Adds nullable **`event_starts_at`**, **`event_ends_at`**, **`event_venue_id`** on **`ticket_projections`**.
- **`app/sql/schema.py`** — SQLAlchemy model fields for those columns.
- **`app/sql/queries.py`** — `upsert_ticket_projection` reads/writes schedule fields.
- **`app/grpc/service/sync.py`** — Maps proto timestamps and venue id into the DB on `SyncTicket`.
- **`app/http/routes/scan.py`** — For **issued** tickets, if schedule is present, returns **`rejected_event_not_started`** or **`rejected_event_ended`** instead of redeeming.
- **`tests/unit/test_scan_service.py`**, **`tests/unit/test_sync_receiver.py`**, **`tests/mocks/box_office_sync_success.py`** — Tests and helpers for schedule-aware sync and scans.
- **`app/grpc/generated/*`** — Regenerated from protos (`make proto`).

**Why:** Gate devices need a **fast, local** decision; **no fulfillment RPC** on `/v1/scans` hot path.

### Cross-cutting / dev

- **`scripts/seed-dev.ts`** — Demo event + fulfillment **`event_inventory`** window widened (e.g. from a short window to roughly **now − 1 day** through **now + 90 days**) so **local scans and e2e** sit inside the allowed window.

**Why:** Avoid false “outside event window” failures during development.

### Small fixes bundled with the same effort (not reschedule domain logic)

- **`services/box-office/src/http/app.ts`** — Scalar API docs config uses top-level **`url`** (compatible with current `@scalar/hono-api-reference` types).
- **`services/box-office/src/http/routes/adminEvents.ts`** — Safer typing after create event; **`upsertEventInventory`** passes **starts/ends** on create when the event has them.
- **`services/box-office/src/http/routes/publicEvents.ts`** — Safer tier map initialization for TypeScript.
- **`services/box-office/src/lib/auth/jwt.ts`** — Stricter typing for **`tenantId`** / **`sub`** claims.

---

## How this impacts the application

| Area | Impact |
| ---- | ------ |
| **Staff / admin** | Can call **reschedule** on events in allowed statuses; system updates inventory, orders, and queues. |
| **Buyers** | See **refund rules tied to the reschedule** (pending-until timestamp on orders; tenant-level default window). |
| **Fulfillment** | Single authoritative apply for inventory + ticket revokes when needed. |
| **Scanners** | Can **reject** scans before start or after end **using local data** once sync has run. |
| **Ops** | Must run **migrations** (box-office Drizzle/SQL + scanner-ingest Alembic) and deploy services together; protos must match after `make proto` / TS generation where applicable. |

---

## Benefits

- **Correct ordering:** Fulfillment first, then box-office, reduces split-brain between inventory and orders.
- **Clear refund policy:**Time-boxed window after reschedule is **enforceable in saga** (`reschedule_pending_until`).
- **Gate performance & resilience:** Scanner decisions stay **local**; flaky networks to fulfillment don’t block a scan verdict.
- **Auditability:** `event_reschedules` row records before/after times and venue plus metadata (versions, revoked counts).

---

## Tradeoffs and decisions (why we did it this way)

| Decision | Tradeoff | Why we still chose it |
| -------- | --------- | ---------------------- |
| **Fulfillment apply before box-office commit** | Two-phase: rare failure could leave fulfillment updated while box-office retry is needed | **Correct seat/inventory semantics** outweighs; retries/idempotency keys mitigate. |
| **Optional schedule on ticket projections** | Old rows without times **skip** window checks (backward compatible) but behavior differs until re-sync | Avoids blocking deploy on backfill; new syncs fill fields. |
| **Notify worker as stub** | No real emails from that path yet | Unblocks pipeline; plug real notifier later. |
| **Revoke seats on venue mismatch** | Some buyers lose specific seats when sections don’t exist at new venue | **Safer than accepting invalid seats**; staff sees revoke counts in response. |
| **Wider dev seed window** | Demo dates less “realistic” | **Stability** for local and CI over calendar realism. |

---

## Operational checklist

1. Apply **box-office** DB migration (including `event_reschedules`, order/tenant columns).
2. Apply **scanner-ingest** Alembic to **head** (ticket projection columns).
3. Deploy **fulfillment-core**, **box-office**, **scanner-ingest** with matching **proto** / generated code.
4. Re-run **seed-dev** (optional) for a comfortable demo window.
5. Confirm **Redis/queues** exist for reschedule job names if you rely on workers in that environment.

---

## Short glossary

- **`ApplyEventReschedule`** — gRPC: “make fulfillment match this new schedule (and venue rules).”
- **`reschedule_pending_until`** — Until this time, treat the order as in a **post-reschedule refund policy** window (saga enforces).
- **`event_starts_at` / `event_ends_at`** on a **ticket projection** — Local copy of the event schedule for **scan-time** checks at the gate.

---


## Manual API checks (Postman)

Import **`postman_collection.json`** (at this repo root) — health checks, public events listing, **admin reschedule**, and **scanner `/v1/scans`**, with variables for `staff_jwt`, URLs, and seed IDs.


