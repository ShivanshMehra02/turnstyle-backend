# Agent prompts — how to use this directory

This directory contains the prompts Abhi gives to Claude Code agents
(one per service, plus the bootstrap agent) to fill in the gaps left
by the schema-design pass. Every prompt requires real end-to-end
tests; none of them allow "mocked" as a substitute for "integration"
when a real Postgres and a real cross-service call is in scope.

## Files

- `00-shared-preamble.md` — **READ FIRST**. Shared rules, reading list,
  definition of done, testing stance, ground rules for the agent loop.
  Every per-service prompt inherits from this file.
- `01-auth-gateway.md` — auth-gateway, the vendor-boundary credential store
- `02-identity-core.md` — identity-core, the authoritative identity
  + root of the state-sync chain + sole caller of auth-gateway
- `03-box-office.md` — box-office, the order saga orchestrator and
  single writer of the `orders` table
- `04-fulfillment-core.md` — fulfillment-core, holds/tickets and the
  reserved-vs-GA branch
- `05-support-core.md` — support-core, ticketing + first in the sync
  chain + bootstrap-failure sink
- `06-payment-gateway.md` — payment-gateway, Stripe-Checkout-shaped
  vendor boundary
- `07-scanner-ingest.md` — scanner-ingest, the Python redemption
  service and cross-language sync receiver
- `08-bootstrap-and-pipeline.md` — the cross-cutting agent that owns
  `docker-compose.yml`, `infra/postgres/`, the root `Makefile`, the
  `.env.example`, and the top-level `tests/e2e/` suite. This agent
  makes `git clone && make test-all` work.

## Suggested run order

You can run the seven service agents in parallel — they each own
their own directory and don't touch each other's files. The
bootstrap agent (`08`) should run AFTER the service agents have at
least produced compiling code, because its e2e suite actually
exercises their handlers.

A reasonable sequence:

1. Service agents 01–07 in parallel.
2. When they've all reported "compiling + unit tests green",
   run the bootstrap agent (08).
3. When the bootstrap agent has docker-compose + Makefile working,
   re-run the service agents to complete their integration and
   E2E tests against the real stack.

Service agents are expected to mark E2E tests `test.skip` with a
TODO if the bootstrap stack isn't available yet. The second pass
un-skips them.

## What every prompt demands

Every per-service prompt has a "Tests — REQUIRED" section that lists
unit tests, integration tests against real Postgres, and end-to-end
scenarios against real cross-service calls. No prompt lets an agent
report "done" without running those tests. If a test can't run
(e.g. the bootstrap pipeline doesn't exist yet), the agent must
explicitly skip it with a TODO and flag it as a known gap in its
changelog entry.

Every agent writes a changelog entry at
`docs/context/changelog/YYYY-MM-DD-{service}.md` containing every
file touched, the test output, and any known gaps.

## The locked decisions

Every prompt explicitly calls out the locked decisions so the agent
doesn't propose alternatives. For reference, the locked decisions
from earlier passes are:

1. Sequential state-sync chain with support-core first (for the
   bootstrap-failure ticket fallback).
2. One-way identity → auth dependency. Auth-gateway never calls
   identity-core.
3. Commit-first rollback rule: caller commits local row first, then
   makes the remote call. Failure marks `provisioning_status` and
   files a ticket; never rolls back.
4. `orders` table is owned only by box-office. Fulfillment-core
   does not read or reference it.
5. Reserved vs GA branch lives inside fulfillment-core's
   `ReserveHolds`. Box-office does not branch on tier kind.
6. Auth-gateway has no `tenant_id` columns, no RLS, no sync chain
   participation. Its vendor-boundary status is enforced at the
   database + role level.
7. Every mutating gRPC method returns a `was_already_*` boolean.
8. Payment-gateway is a real service (Shape A, Stripe Checkout),
   not a mock. Real HMAC webhooks.
9. Scanner-ingest is Python + FastAPI + SQLAlchemy async + grpcio
   server for the cross-language piece.
10. One Postgres cluster, many databases. Auth-gateway's database
    lives in the same cluster as the platform DBs. The vendor
    boundary is database + role, not cluster.
