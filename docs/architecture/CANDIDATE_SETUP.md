# CANDIDATE_SETUP.md

Setup guide for candidates working in this codebase. Everything you
need to bring the platform up locally and start exploring. The
deeper architectural reasoning lives in the other docs in this
directory — read those after you've got the stack running.

> Note for interviewers: the round-by-round hints, the reasoning
> behind the state-sync chain ordering, and the list of seeded
> imperfections live in the gitignored `SETUP.md` next to this file.
> This file is the spoiler-free version.

## Prerequisites

- Docker Desktop (or any docker-compose v2 environment)
- `make`
- For host-side iteration: `node >= 20`, `bun >= 1.1`, `python3 >= 3.12`

You do NOT need a local Postgres or Redis — they run in containers.

## First boot

```sh
cd backend
cp .env.example .env

make up                     # postgres + redis only
make db-bootstrap           # confirms init scripts ran
make db-migrate-all         # runs every service's migrations
make seed                   # deterministic dev fixtures
make dev                    # bring up the full stack
```

When `make dev` returns, every service is running, and the services
with healthchecks are healthy. Hit a few readiness / health endpoints
to confirm:

```sh
curl http://localhost:3000/readyz    # auth-gateway (DB-backed readiness)
curl http://localhost:3001/health    # box-office
curl http://localhost:3003/readyz    # identity-core
```

Tail logs with:

```sh
docker compose logs -f identity-core
```

## What got seeded

Run by `scripts/seed-dev.ts`:

- Tenant: `Acme Tickets` (ID `11111111-1111-1111-1111-111111111111`)
- Staff user: `alice@acme.test` (owner role)
- Venue: `The Round Room`
- Event: `Spring Showcase` with one reserved tier and one GA tier
- Two buyers: `buyer-a@example.test`, `buyer-b@example.test`

These IDs are stable across runs. Use them in any ad-hoc curl you
write while exploring.

## Running tests

```sh
make test-unit         # per-service unit tests, fast
make test-integration  # per-service integration tests against the live DB
make test-e2e          # cross-service e2e suite, slower
make test-all          # all of the above
```

On the first `make test-*` run, the root Makefile creates a local
virtualenv at `services/scanner-ingest/.venv` and installs the Python
dev dependencies needed by `scanner-ingest`. No global `pytest`
install is required.

The e2e suite lives at `tests/e2e/` and uses real HTTP and gRPC. No
mocks. If a service isn't ready, those tests fail loudly rather than
skipping.

## Resetting state

```sh
make down              # stop the stack, keep volumes
make nuke              # stop the stack AND drop volumes
                       # (forces a fresh init script run on next up)
```

Use `make nuke` when you've corrupted the DB beyond easy repair.
Volume data is the only state that persists between runs.

## Connecting psql

```sh
make psql DB=identity_core    # logs in as nucleus_owner
```

Or, from outside the compose network:

```sh
psql -h localhost -p 55432 -U nucleus_owner -d identity_core
# password: nucleus_owner_dev
```

`nucleus_owner` bypasses RLS — useful for inspection but never for
application-level queries. See `RLS.md` for the full role model.

## Where to go next

- `OVERVIEW.md` — high-level architecture
- `RLS.md` — three roles + the policies on every tenant table
- `IDEMPOTENCY.md` — the `was_already_*` contract
- `ORDER_SAGA.md` — the box-office order state machine
- `STATE_SYNC.md` — the identity-core push chain
- `GRPC_CONVENTIONS.md` — request/response shape
- `STACKS.md` — why three different ORMs (it's not by accident)
