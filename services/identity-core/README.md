# identity-core

Authoritative source of truth for tenants, users, memberships, and buyers. Every other service holds a projection of this data, kept in step by `TenantSyncService` pushes plus an hourly pull-based reconciliation job.

## Responsibilities

* Own the canonical `tenants`, `users`, `memberships`, and `buyers` tables.
* Expose `IdentityService` (gRPC) for reads and writes.
* Drive the tenant provisioning chain — a sequential push through `support-core`, `box-office`, `fulfillment-core`, `scanner-ingest` on every tenant mutation. See `backend/docs/architecture/STATE_SYNC.md`.
* Run the hourly reconciliation scan and answer `ListTenantsModifiedSince` for downstream pullers.
* File a `TENANT_PROVISIONING_FAILURE` ticket in `support-core` when a push exhausts its retries.

## Does not

* Not an auth service. JWT issuance and JWKS live in `auth-gateway` (vendor boundary). `identity-core` never mints a token.
* Not an authorization service in the request-path sense. It stores memberships; services that need to enforce authorization do so locally against their own membership projection.

## Stack

**Node.js + TypeScript, Express, Sequelize.** gRPC server (`IdentityService`), gRPC client (`TenantSyncService` against every downstream), REST endpoints for admin console use via `admin-ui`. BullMQ for the sync retry queue and the hourly reconciliation job.

Tests: **Jest + Supertest**.

Pairs with `fulfillment-core` as the Sequelize half of the repo. See `backend/docs/architecture/STACKS.md` for why the TypeScript services are split across two stacks.

## Database setup

Sequelize pipeline. Single entry point: `npm run db:setup`, which chains `db:setup-rls` (creates the `nucleus_owner` postgres role via `src/scripts/create-nucleus-owner-role.js` then runs `sequelize-cli db:migrate`) and `db:seed:all`. Migrations live at `src/migrations/`, seeders at `src/seeders/`, RLS functions and policies in a dedicated migration file named to match the HR service convention. The admin-tenant seed lives inside a migration (not a seeder) because later migrations depend on the admin tenant row existing. See `backend/docs/architecture/DB_SETUP.md` and `backend/docs/architecture/RLS.md`.

## Proto files

* `proto/server/identity.proto` — `IdentityService`, owned here.
* `proto/client/sync.proto` — `TenantSyncService`, called by identity-core against every receiver.
* `proto/common/common.proto` — shared primitives.
