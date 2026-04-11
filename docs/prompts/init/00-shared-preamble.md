# Shared preamble — READ FIRST

Every per-service prompt in this directory inherits these rules. Do not
start on a per-service prompt until you have read this file and the
context docs it points to. When a per-service prompt says "follow the
shared preamble", this is what it means.

## What this codebase is

Turnstyle is a **fictional interview codebase for Nucleus Cloud hiring**.
Abhi is building it solo. It needs to look like a real multi-service
SaaS that has been worked on for a year. There is no production
deployment. Comments, TODOs, and structural messiness are features, not
bugs — candidates will read this code under timed conditions and form
opinions about the people who wrote it.

## Read these before writing any code

In order:

1. `backend/docs/context/00-handoff-overview.md` — repo overview, what's done, what's not
2. `backend/docs/context/01-schema-conventions.md` — the three RLS templates, ORM matrix, naming rules, drizzle/sequelize gotchas already resolved
3. `backend/docs/context/02-order-saga.md` — the full order saga state machine, compensators, attempt-counter handling, what candidates miss
4. `backend/docs/context/03-state-sync.md` — the tenant push chain (identity-core → support-core → box-office → fulfillment-core → scanner-ingest) and why support-core is first
5. `backend/docs/context/04-rls-and-roles.md` — three platform roles, the `auth.*` helpers, `SET LOCAL` per-transaction pattern, why auth-gateway has no RLS
6. `backend/docs/context/05-auth-identity-seam.md` — the direction-locked identity ↔ auth seam, HMAC wire format, rollback rule, internal admin API
7. The service's own `README.md`
8. The existing files in the service you're working on — do not rewrite what already exists if it's correct; extend it

Stop and ask Abhi before deviating from anything marked "locked" in
those docs. The locked decisions are: sequential state-sync chain with
support-core first, one-way identity→auth dependency, commit-first
rollback rule, `orders` table owned only by box-office, reserved/GA
branch lives inside fulfillment-core, no `tenant_id` in auth-gateway,
no RLS in auth-gateway, every mutating RPC returns `was_already_*`.

## Non-negotiable rules

1. **Comment voice.** Match the existing voice in identity-core and
   box-office: terse, opinionated, "this is the round-1 candidate
   trap", "do not touch this from box-office", "we don't trust the
   caller". Explain *why* a decision was made, not just *what* the
   code does. If you make a non-obvious choice, your comment should
   let the next reader judge whether the tradeoff is still the right
   one.
2. **RLS is not optional.** Every tenant-scoped query runs under a
   role that is subject to RLS. If a query appears to work without a
   `SET LOCAL app.tenant_id` / `SET LOCAL app.user_id` in the same
   transaction, that means the test is running as `nucleus_owner`
   and is lying to you. Fix the test, not the query.
3. **Idempotency is not optional either.** Every mutating gRPC method
   takes an idempotency key of the form `{op}:{order_id}:{attempt_n}`
   and returns a `was_already_*` boolean. Handlers MUST read the
   idempotency_keys table inside the same transaction as the write.
   Replay returns the stored response verbatim.
4. **Commit-first rollback rule** (for identity-core ↔ auth-gateway,
   and for box-office ↔ fulfillment-core ↔ payment-gateway). The
   caller commits its local row before making the remote call. On
   remote failure, mark `provisioning_status='failed'` (or the saga
   equivalent) and let the reconciler retry. Do NOT roll back a
   committed local row. The reasoning is in `05-auth-identity-seam.md`
   and `02-order-saga.md`.
5. **Version-guarded receivers.** Every `Sync*` RPC receiver ignores
   `incoming.version <= local.version` and returns a no-op success.
   It does not throw. This is the protocol with the push chain.
6. **One writer per aggregate.** Only box-office writes `orders`.
   Only fulfillment-core writes `holds`, `event_seats`, `tickets`.
   Only identity-core writes the authoritative `tenants`, `users`,
   `memberships`, `buyers`. Other services read projections they
   maintain themselves via the sync chain.
7. **No direct DB-to-DB access across services.** The only way service
   A reads service B's data is (a) a gRPC call into service B, or
   (b) service B's sync pushes that A holds as a local projection.
   There is no shared schema, no cross-schema joins, no foreign keys
   across service boundaries.

## What "done" means for every service prompt

1. The code compiles under `npx tsc --noEmit` (TS services) or
   `python -m mypy` / `ruff check` (scanner-ingest).
2. The linter passes (`npm run lint` or equivalent).
3. Unit tests pass (`npm test` / `pytest`).
4. Integration tests pass against a real Postgres+Redis stack booted
   by the root `docker-compose.yml`. "Mocked" is not "integration".
   If the root compose doesn't exist yet, say so in your report — do
   not invent your own mocks to dodge the requirement.
5. End-to-end tests pass. These are the scenario tests that exercise
   a full user-facing flow across multiple services. See the
   per-service "Tests" section for which E2E scenarios this service
   is responsible for.
6. Every public handler has at least one happy-path test and at least
   one failure-path test.
7. The service's README is updated if the surface changed.
8. You filed a short changelog entry under
   `docs/context/changelog/{YYYY-MM-DD}-{service}-{summary}.md`
   listing every file you touched and why.

If ANY of 1–7 fails, the work is not done. Do not report "complete" on
a service until all of them are green. If a test is failing for a
reason you cannot fix (e.g. a cross-service dependency you are not
allowed to touch), mark it `test.skip(...)` with a TODO comment
referencing the other service and report it as a known gap in your
changelog entry.

## Testing stance — this is the main ask

> Currently one agent is running per service to fix all gaps. The
> prompt MUST REQUIRE end-to-end testing for all queries and all
> service-level logic.

This is not optional. Every per-service prompt below ends with an
explicit "Tests" section listing the unit tests, integration tests,
and E2E scenarios that must pass before the work is considered done.
You do not get to skip them, you do not get to mock them away, you do
not get to leave them as `.gitkeep` directories. The schema pass left
many of those directories as placeholders; this pass fills them.

For every query you write, there must be a test that:
1. Runs the query against a real Postgres instance (not a mock).
2. Runs under the correct role (`nucleus_services` or `authenticated`,
   never `nucleus_owner` in application tests — owner is for
   migrations only).
3. Sets the correct session GUCs (`app.tenant_id`, `app.user_id`)
   inside the transaction.
4. Asserts both the happy path AND at least one RLS-negative case
   where a different tenant's row is invisible.

For every gRPC / REST handler you write, there must be a test that:
1. Constructs a valid request and asserts the handler's effect on the
   database.
2. Constructs an idempotent replay and asserts `was_already_*=true`
   (for mutating RPCs) and that the database state is unchanged.
3. Asserts the failure mode: what happens when a required dependency
   (auth-gateway, payment-gateway, the DB itself) is unreachable.

For every worker / saga step you write, there must be a scenario test
that walks the aggregate through the state machine end-to-end,
including at least one forced failure on the critical path.

The cross-service integration tests live in the root test pipeline
described in `docs/prompts/08-bootstrap-and-pipeline.md`. Your service's
job is to (a) expose the handlers those tests exercise and (b) pass
them.

## How to report results

At the end of your run, produce a file at
`docs/context/changelog/{YYYY-MM-DD}-{service}.md` containing:

1. Every file you created or modified, grouped by directory, with a
   one-line description.
2. The output of `npm test` / `pytest` for unit tests.
3. The output of the integration test run.
4. The output of the E2E scenario tests (or an explicit "skipped
   because X, tracked as known gap" note if the pipeline could not
   run).
5. Any decisions you made that deviated from the context docs, with
   the reasoning.
6. A list of any new TODOs or known gaps you introduced, with an
   estimate of how big each one is.

Do NOT report "complete" unless every one of those sections has real
content.

## Ground rules for the agent loop

- You are one of seven agents running in parallel, one per service.
  You own your service directory end-to-end. You do NOT edit files in
  other services' directories. If you need another service to change,
  file a TODO in your changelog and move on.
- You MAY edit shared files: `docs/context/*.md`, root
  `docker-compose.yml`, `infra/postgres/*`, `.env.example`. Do so
  conservatively and with a clear commit message.
- You MAY NOT edit another service's migrations, models, or handlers.
- Every `.proto` file is sacred — do not change an existing field
  number, do not rename a message, do not remove a field. If you need
  to add a field, add it at the end with a new field number and
  update the changelog.
- If you discover a bug in a file owned by another service, file it
  as a TODO in your changelog under "known gaps" and move on. Do not
  fix it from your agent.
