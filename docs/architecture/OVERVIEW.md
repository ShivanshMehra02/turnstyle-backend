# Turnstyle — Architecture Overview

Turnstyle is a fictional multi-tenant event-ticketing platform. Organizers (tenants) publish events, buyers (platform-global) purchase tickets, and on-site scanners redeem them at the gate.

This document is the entry point for the architecture. Read it first, then follow the links to the topic-specific docs for the decisions behind the current shape.

## Services

| Service | Stack | Role | Touched in interviews? |
|---|---|---|---|
| `auth-gateway` | Node + Express + Sequelize | JWT issuance + JWKS + HMAC-authenticated internal admin API for identity-core to provision credential rows. Cognito-shaped. No RLS, private DB. **Vendor boundary — treat as third party.** See `docs/context/05-auth-identity-seam.md`. | No |
| `payment-gateway` | Bun + Hono + Drizzle | Payment intents, hosted checkout page, signed webhooks, refunds. Stripe-Checkout-shaped. **Vendor boundary — treat as third party.** | No |
| `identity-core` | Node + Express + Sequelize | Tenants, users, memberships, buyers. Source of truth; pushes state-sync to downstreams. | Yes |
| `box-office` | Bun + Hono + Drizzle | Catalog (events, tiers, sections), order-saga orchestrator, payment-webhook receiver. | Yes |
| `fulfillment-core` | Node + Express + Sequelize | Seat inventory, holds, tickets, redemption. Knows nothing about money. | Yes |
| `support-core` | Bun + Hono + Drizzle | Support tickets + audit log + SLA. System-of-last-resort for saga failures. | Yes |
| `scanner-ingest` | Python + FastAPI + SQLAlchemy async | On-site scanner ingestion. Cross-language gRPC participant. | Yes |

The TypeScript services run on two distinct stacks — Node + Express + Sequelize and Bun + Hono + Drizzle — split deliberately so that the natural reading paths through the repo cross the boundary and force a real context switch. Of the four interview-fair-game services, the split is exactly two on each stack. See `STACKS.md` for the full reasoning.

Roughly 6,500 LOC of backend. Five services are fair game for interviews; two (the auth and payment gateways) are vendor boundaries documented as third-party.

## Shape of a booking (the one-paragraph version)

A buyer signs in via `auth-gateway`, browses an organizer's event through `box-office`, and hits checkout. `box-office` asks `fulfillment-core` (gRPC) to reserve holds for the chosen seats or GA quantity, then creates a payment intent at `payment-gateway` (REST), and redirects the buyer to a hosted page. The buyer submits the page; the gateway fires a signed webhook back to `box-office`, which drives the order saga through `ConfirmHolds → IssueTickets` on `fulfillment-core`. On event day, `scanner-ingest` validates each ticket via gRPC against `fulfillment-core` and records the redemption. Throughout, `support-core` holds the audit log and is the catch-all for failures that could not be recovered automatically.

## Transport conventions

All internal, service-to-service communication is gRPC, with two exceptions: `auth-gateway` and `payment-gateway` are REST because their real-world analogues (Cognito, Stripe) are REST and we deliberately preserve that shape. `box-office` exposes a public REST API for browsers; its only gRPC surface is as a `TenantSyncService` receiver. See `GRPC_CONVENTIONS.md`.

## Key architectural decisions and where to read about them

* **Which service runs on which stack and why the TypeScript half is deliberately split across two stacks** → `STACKS.md`.
* **Why the order saga is orchestrated from `box-office` and `fulfillment-core` is purely a participant** → `ORDER_SAGA.md`.
* **Why tenant provisioning is a sequential push chain with `support-core` first** → `STATE_SYNC.md`.
* **Why idempotency keys are orchestrator-generated and carry an `attempt_n`** → `IDEMPOTENCY.md`.
* **Why the payment gateway is a real service, not a mock, and why Stripe Checkout (Shape A) and not Elements (Shape B)** → `PAYMENTS.md`.
* **Ownership model: venues vs sections vs tiers vs seats, platform-global vs tenant-scoped** → `OWNERSHIP_MODEL.md`.
* **gRPC conventions: `RequestContext`, `version`, `ErrorDetail`, idempotent-replay signalling** → `GRPC_CONVENTIONS.md`.
* **Per-service on-disk layout, why each stack follows its native reference codebase, and the shared-nothing principle** → `LAYOUT.md`.
* **The three-postgres-role RLS model, per-request session context, and the admin-tenant bootstrap window** → `RLS.md`.
* **How each service brings its database up from empty: phase model for Drizzle, `sequelize-cli` pipeline for Node, hybrid for Python** → `DB_SETUP.md`.

## What this repo is *not*

This is a deliberately fictional codebase built for technical interviews. It is not, and must not be confused with, any real Nucleus service. No real platform code has been used or referenced. The domain (event ticketing) was picked because it has clean multi-tenancy, a real saga, and famous failure modes (overselling, double-charging) — not because Nucleus does anything like it.
