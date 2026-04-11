# fulfillment-core

Seat inventory, holds, ticket issuance, and redemption. A pure participant in the order saga — it knows nothing about money, payments, or orders-as-financial-objects.

## Responsibilities

* Own `seat_holds`, `seat_assignments`, `tickets`, `ticket_redemptions`, and the event-scoped inventory denormalised from `box-office`'s catalog via `UpsertEventInventory`.
* Expose `FulfillmentService` (gRPC) with idempotent `ReserveHolds`, `ReleaseHolds`, `ConfirmHolds`, `IssueTickets`, `RevokeTickets`, and the scanner-facing `ValidateTicketForRedemption` + `RecordRedemption`.
* Receive `TenantSyncService` pushes from `identity-core`.

## Does not

* **Never writes to the `orders` table.** `box-office` is the sole writer. `fulfillment-core` takes an opaque `order_id` string as a correlation handle and does not interpret it as a financial object.
* Does not call `payment-gateway`. Does not know payments exist.
* Does not expose any REST. gRPC only.

## Stack

**Node.js + TypeScript, Express, Sequelize.** gRPC server (`FulfillmentService` + `TenantSyncService` receiver), gRPC client (`SupportService`, in one place — to file a `REFUND_FAILURE` ticket when a refund participant op fails in a way that needs human attention). Express hosts a minimal admin REST surface for internal operators; the candidate-facing surface is gRPC.

Tests: **Jest + Supertest**.

Pairs with `identity-core` as the Sequelize half of the repo. The cross-stack pair against `box-office` (Drizzle) is the load-bearing context-switch for the senior round-1 reading path. The Mid Full Stack JD names Sequelize specifically — this is the canonical surface for that role. See `backend/docs/architecture/STACKS.md`.

## Database setup

Sequelize pipeline. Single entry point: `npm run db:setup`, which chains `db:setup-rls` (creates `nucleus_owner` then runs `sequelize-cli db:migrate`) and `db:seed:all`. Migrations at `src/migrations/`, seeders at `src/seeders/`, RLS policies in a dedicated migration file. See `backend/docs/architecture/DB_SETUP.md` and `backend/docs/architecture/RLS.md`.

## Proto files

* `proto/server/fulfillment.proto` — `FulfillmentService`, owned here.
* `proto/server/sync.proto` — `TenantSyncService` receiver contract.
* `proto/client/support.proto` — `SupportService` client contract.
* `proto/common/common.proto` — shared primitives.

## Things candidates should notice in round 1

* The `oneof` on `HoldItem` (reserved seating vs GA). The branch lives in `ReserveHolds` and is the first place many candidates get lost.
* Every mutating RPC is idempotent and returns `was_already_*`. Trace where those booleans come from and what they imply for the saga caller.
* `ConfirmHolds` and `IssueTickets` are separate on purpose. Why?
