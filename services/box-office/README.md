# box-office

The catalog-facing service and the order-saga orchestrator. This is the single most-read service in the interview repo — round 1 starts with "walk me through what happens when a buyer checks out" and the answer lives almost entirely inside this service's `order-saga.ts` module.

## Responsibilities

* Own the catalog: `events`, `tiers`, `sections` (as references to platform-owned section rows), and the `event_tier_sections` join table.
* Own the `orders` table. **Sole writer.** No other service mutates order state. See `docs/state-machines/ORDERS_STATE_MACHINE.md`.
* Orchestrate the order saga: call `fulfillment-core` (gRPC) for holds / confirmations / ticket issuance, call `payment-gateway` (REST) for payment intents and refunds, handle the signed payment webhook, own the return page, own the recovery worker for `pending_resolution`.
* Expose the public REST API buyers hit through the browser.
* Receive `TenantSyncService` pushes from `identity-core` into a local projection.

## Does not

* Does not talk to scanners. Redemption runs through `scanner-ingest → fulfillment-core`.
* Does not know how tickets are stored or how seats are held. It calls `fulfillment-core` and trusts the result.
* Does not expose any gRPC surface except `TenantSyncService` as a receiver. There is no `BoxOfficeService` gRPC. Admin operations are REST.

## Stack

**Bun + TypeScript, Hono, Drizzle ORM.** Public REST API on Hono, webhook receiver on Hono, gRPC server for the `TenantSyncService` receiver, gRPC clients for `fulfillment-core` and `support-core`. BullMQ workers for hold-expiry, payment polling, order resolution, email, and organizer-webhook delivery — running under Bun, which we have validated in production for over a year.

Tests: **`bun:test`** (Jest-compatible API) plus Hono's built-in `app.request(...)` test harness for HTTP integration tests.

Pairs with `support-core` as the Drizzle half of the repo. The cross-stack pair against `fulfillment-core` (Sequelize) is the load-bearing context-switch for the senior round-1 reading path. See `backend/docs/architecture/STACKS.md`.

## Database setup

Drizzle phased pipeline under `infra/postgres/`: `001-create-users` (runs via Docker `init-db/`), `002-box-office-schema-core` (raw SQL, pre-migrate), `003-drizzle` (Drizzle migrations), `004-helpers-and-grants` (raw SQL, post-migrate), `seed/`. Single entry point: `bun db:setup` runs `src/db/setup/{setup,migrate-first,migrate,setup-post,seed}.ts` in order. `migrate-first.ts` carves out the admin-tenant bootstrap window between Drizzle migration 0000 and the rest. See `backend/docs/architecture/DB_SETUP.md` and `backend/docs/architecture/RLS.md`.

## Proto files

* `proto/server/sync.proto` — `TenantSyncService` receiver contract.
* `proto/client/fulfillment.proto` — `FulfillmentService` client contract.
* `proto/client/support.proto` — `SupportService` client contract (for filing tickets on saga failures).
* `proto/common/common.proto` — shared primitives.

## Key docs

* `docs/state-machines/ORDERS_STATE_MACHINE.md` — the order state machine, every transition, and the single-writer invariant.
* `backend/docs/architecture/ORDER_SAGA.md` — the decisions behind the state machine.
* `backend/docs/architecture/IDEMPOTENCY.md` — the guard-read pattern that every BullMQ worker in this service must implement.
