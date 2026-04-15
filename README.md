# Turnstyle backend

Multi-service ticketing platform. Seven services on a single Postgres
cluster, one Redis, with a sync chain that pushes tenants/users out
from identity-core to the four downstream services.

## Quick start

```sh
git clone <repo>
cd turnstyle/backend

cp .env.example .env        # review the dev defaults; never commit .env
make up                     # postgres + redis
make db-bootstrap           # confirm init scripts ran
make db-migrate-all         # run every service's migrations
make seed                   # deterministic dev fixtures
make dev                    # bring up the full stack

curl http://localhost:3001/health   # box-office
```

For tests:

```sh
make test-unit
make test-integration
make test-e2e
make test-all
```

The first `make test-*` run also bootstraps a repo-local Python
virtualenv under `services/scanner-ingest/.venv` and installs that
service's dev dependencies. You only need `python3 >= 3.12` on the
host; you do not need a global `pytest`.

`make help` lists every target.

## Services and ports

| Service | HTTP | gRPC | Database | Notes |
|---|---|---|---|---|
| auth-gateway | 3000 | — | `auth_gateway` | vendor boundary, no RLS |
| box-office | 3001 | 50051 | `box_office` | order saga lives here |
| support-core | 3002 | 50052 | `support_core` | first in sync chain |
| identity-core | 3003 | 50053 | `identity_core` | source of truth for tenants/users |
| fulfillment-core | 3004 | 50054 | `fulfillment_core` | seats/holds/tickets |
| scanner-ingest | 3005 | 50055 | `scanner_ingest` | gate scans (Python) |
| payment-gateway | 4000 | — | `payment_gateway` | vendor, no tenant scoping |

The full table with dependencies lives in `docs/architecture/PORTS.md`.

## Where things live

- `services/` — one directory per service.
- `infra/postgres/init/` — central role + database + auth-schema
  bootstrap. Mounted into the postgres container at first boot.
- `tests/e2e/` — cross-service end-to-end suite (vitest).
- `scripts/seed-dev.ts` — deterministic dev fixtures.
- `docs/context/` — handoff docs and the locked architecture
  decisions. Read these before changing anything load-bearing.
- `docs/architecture/` — the per-area design docs (RLS, idempotency,
  the order saga, the state-sync chain, etc).

## Conventions you should not break

- **One writer per aggregate.** Only box-office writes `orders`. Only
  fulfillment-core writes `holds`, `event_seats`, `tickets`. Only
  identity-core writes the authoritative `tenants`/`users`/`memberships`.
- **No cross-service DB access.** Service A reads service B via gRPC
  or via B's sync push, never via a shared DB connection.
- **RLS is on every tenant table.** Tests that pass without
  `SET LOCAL app.tenant_id` are running as `nucleus_owner` and lying.
- **Idempotency is mandatory.** Every mutating gRPC method takes
  `{op}:{order_id}:{attempt_n}` and returns `was_already_*`.

See `docs/context/00-handoff-overview.md` for the rest.
