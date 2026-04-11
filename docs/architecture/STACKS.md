# Service Stacks

Turnstyle deliberately runs on three stacks across its seven services. The split is not an accident — it serves the interview loop directly, and it serves it in a way that maps onto the role JDs we are hiring against. This document is the canonical statement of which service is on which stack and why.

## The split

| Service | Stack | Tests |
|---|---|---|
| `identity-core` | Node.js + Express + Sequelize | Jest + Supertest |
| `fulfillment-core` | Node.js + Express + Sequelize | Jest + Supertest |
| `box-office` | Bun + Hono + Drizzle | `bun:test` (Jest-compatible) + Hono `app.request()` harness |
| `support-core` | Bun + Hono + Drizzle | `bun:test` + Hono `app.request()` harness |
| `scanner-ingest` | Python (FastAPI + SQLAlchemy async) | pytest + httpx |
| `auth-gateway` | Node.js + Express + Sequelize (private DB, no RLS) | Jest |
| `payment-gateway` | Bun + Hono + Drizzle | `bun:test` |

PostgreSQL is shared across the TypeScript and Python services with logical isolation via per-service schemas. Redis is shared for BullMQ on the TypeScript services. gRPC is the inter-service transport everywhere except across the auth and payment vendor boundaries, which are REST.

## Why two TypeScript stacks instead of one

The Senior Backend JD asks specifically for "fluency in one ORM and speed to learn the other" and names both Sequelize and Drizzle by name. The Mid Full Stack JD names Sequelize without naming Drizzle. The Senior Full Stack JD names both. Our interview loop needs a codebase where a senior candidate has to demonstrably move between the two without losing footing, and a mid-level candidate has a clean Sequelize surface that doesn't require them to also master Drizzle on day one.

A single-ORM repo cannot test that. A two-ORM repo where the two halves never touch each other does not test it either — the candidate just stays on whichever side they already know. The split is meaningful only if the natural reading paths through the repo cross the boundary, which they do: the order saga in `box-office` (Drizzle) calls `fulfillment-core` (Sequelize) over gRPC, and round 1 of the senior loop opens with a question that walks the candidate across exactly that boundary. The split is load-bearing for that one round.

The choice to pair the two ORMs with different runtimes (Node + Express on the Sequelize side, Bun + Hono on the Drizzle side) raises the stakes of the context switch. A candidate who only knows Express and Sequelize will not be able to fake their way through the Bun + Hono + Drizzle side; the function signatures are different, the request and response shapes are different, and the test runner is different. We want this. The Senior Backend JD says this is not a learning opportunity at this level, and the stack split is how we make the JD honest.

## The pairing decisions

`box-office` and `fulfillment-core` must be on opposite stacks. This is the load-bearing constraint. The senior round-1 prompt is "walk me through what happens when a buyer checks out", and the answer crosses this boundary in the first thirty seconds. Putting them on the same stack would collapse the context switch and waste the strongest reading path in the repo.

`box-office` lands on Bun + Hono + Drizzle for one specific reason: `order-saga.ts` is the most-read file in the repo and Drizzle's typed query builder produces noticeably more readable saga code than Sequelize's model methods. The orchestrator's transitions read as small typed SQL fragments in Drizzle, where in Sequelize they read as a chain of model calls plus where-clause objects. For a file we want a candidate to be able to walk a panel through verbally, the Drizzle version wins.

`fulfillment-core` lands on Node + Express + Sequelize. The data model is the densest in the repo (seats, holds, assignments, tickets, redemptions) and Sequelize models map cleanly onto entity-heavy domains. It is also the natural home for the Mid Full Stack JD's named Sequelize requirement: it has CRUD-shaped surfaces, no saga to reason through, and a well-bounded scope. A mid-level candidate landing in `fulfillment-core` for a feature exercise will have somewhere coherent to work without needing to also master the Drizzle side.

`identity-core` lands on Node + Express + Sequelize as the second Sequelize service. It is the gRPC client orchestrator of the state-sync chain — when a tenant is created, identity-core is the service that pushes the chain through every receiver. Pairing it with `fulfillment-core` on the same stack gives the Sequelize side a coherent identity: it is the entity-heavy backbone of the platform. The pairing also means that any candidate exercise on the Sequelize side has a real RPC-client example (identity-core calling out) and a real RPC-server example (fulfillment-core's `FulfillmentService`).

`support-core` lands on Bun + Hono + Drizzle as the second Drizzle service. The audit log shape (`ticket_events`, immutable, append-only, wide rows) is exactly what Drizzle's schema-first style was designed for. Pairing it with `box-office` on the same stack also gives the Drizzle side an admin-read identity: both services are what `admin-ui` reads from most often. The state-sync receiver code on `support-core` provides the Drizzle side's example of being a sync server, complementing `identity-core`'s example of being a sync client on the Sequelize side.

`scanner-ingest` stays on Python (FastAPI + SQLAlchemy async). It is the cross-language gRPC participant: a server-side `TenantSyncService` implementation in Python, called by `identity-core` over gRPC from a Node service, with byte-compatible protobuf schemas. The Senior Backend JD names FastAPI, SQLAlchemy, and asyncio explicitly. The cross-language path is also the redemption path that opens round 1 if you choose the alternate prompt ("walk me through what happens when a buyer scans a ticket at the gate"), which crosses Python → gRPC → Node + Sequelize.

`auth-gateway` runs on Node + Express + Sequelize, the same stack as `identity-core` and `fulfillment-core`. It is a vendor boundary, but the boundary lives at the *database* layer (separate `auth_gateway` DB, separate `auth_gateway_owner` / `auth_gateway_app` roles, boot-time `current_database()` guardrail), not at the ORM layer. There is **no RLS** in this service and **no `tenant_id`** anywhere — it is the only service in the platform without RLS, on purpose. Issues JWTs, serves JWKS, exposes an HMAC-authenticated internal admin API for identity-core to provision credential rows. Off-limits in interviews. See `docs/context/05-auth-identity-seam.md`.

`payment-gateway` runs on Bun + Hono + Drizzle. Also a vendor boundary, also off-limits, but unlike `auth-gateway` it has a real schema (`payment_intents`, `charges`, `webhook_endpoints`, `webhook_deliveries`, `api_keys`) and an outbound webhook delivery worker. Bun + Hono is a good fit for two reasons specific to this service: Hono's HTML helpers make the hosted-payment-page rendering cleaner than templating in Express, and the outbound webhook worker benefits from Bun's faster process startup when scaled. Off-limits in interviews regardless.

## Stack totals

Bun + Hono + Drizzle: three services (`box-office`, `support-core`, `payment-gateway`).
Node + Express + Sequelize: three services (`identity-core`, `fulfillment-core`, `auth-gateway`).
Python + FastAPI + SQLAlchemy async: one service (`scanner-ingest`).

Of the four services that are fair game in interviews, the split is exactly two on each TypeScript stack: `identity-core` + `fulfillment-core` on Sequelize, `box-office` + `support-core` on Drizzle. This is deliberate — it means a candidate cannot avoid either side of the repo by picking which service to read.

## Why not Express on Bun

Bun runs Express in compatibility mode and most of the time it works. We are not doing that. The two reasons: Hono is the framework anyone running Bun in production would actually pick (Express on Bun is a "I know this already" choice, not an architecture choice), and the point of the stack split is to force a real context switch — Express on Bun erodes the boundary because the function signatures stay familiar even though the runtime has changed. We want senior candidates to read a `Hono` `Context` and a `Request`/`Response` Web API surface and adapt, not skim past it because it looks like Express.

If you are reading this from the Senior Full Stack JD: yes, the JD names Express. The honest reading is that the Sequelize side of the repo (where mid-level candidates will spend most of their time) is on Express, and the Drizzle side is on Hono. Senior full-stack candidates are expected to read both. This is consistent with the JD's "comfortable reading and extending unfamiliar services" line.

## Why not Bun + grpc

It is. Bun's gRPC support is production-quality as of mid-2025; we run it on the three Bun services without compatibility shims. Earlier drafts of this document carried a "Node grpc-js maturity" footnote — that footnote was wrong and has been removed. The stack-fit reasoning in the rest of this document is what drives the split, not transport availability.

## Test frameworks

Each TypeScript stack uses the test framework idiomatic to its runtime:

* Sequelize / Express services run on **Jest + Supertest**. Both are named in the Senior Backend JD; Supertest is the standard HTTP integration harness in the Express ecosystem and pairs cleanly with Sequelize transactions.
* Drizzle / Hono / Bun services run on **`bun:test`**, which is Jest-compatible at the API level. There is no Supertest equivalent on Bun, so HTTP tests use Hono's built-in `app.request(...)` test harness directly. This is the idiomatic Bun + Hono approach; it produces tests that look slightly different from the Express side, which is the point.

`scanner-ingest` runs **pytest + httpx** for HTTP tests and the standard `grpc.aio.server` test fixtures for gRPC.

## Deployment

All seven services target ECS with one container per service. Configuration is loaded from AWS Secrets Manager at startup. Logs go to CloudWatch. There is no message bus — see `OVERVIEW.md` for why we deliberately did not introduce SQS, even though the Senior Backend JD names it.

## What happens when you change a proto

Because proto files are duplicated per service (see `GRPC_CONVENTIONS.md`), a change has to be made in every consumer's `proto/{client,server,common}` directory and then regenerated. The two TypeScript stacks use different codegen tooling — `ts-proto` on the Node side, the same `ts-proto` on the Bun side (it runs fine under Bun) — so the generated TypeScript is byte-identical across stacks. Python uses `grpcio-tools`. There is no shared package registry; the duplication is the synchronisation mechanism, intentionally, until we outgrow it.
