# Turnstyle root Makefile.
#
# Targets are designed to work from a cold clone:
#
#   make up               # postgres + redis only
#   make db-bootstrap     # confirm init scripts ran
#   make db-migrate-all   # run every service's migrations
#   make db-smoke         # RLS bypass check across all platform DBs
#   make seed             # deterministic dev fixtures
#   make dev              # full stack
#   make wait-healthy     # block until every container is Up + healthy
#   make test-unit        # per-service unit tests
#   make test-integration # per-service integration suites against live DB
#   make test-e2e         # cross-service e2e suite under tests/e2e/
#   make test-e2e-cold    # nuke → full cold-start → e2e
#   make test-all         # unit + integration + e2e (against existing stack)
#   make test-all-cold    # nuke → full cold-start → all tests (CI target)
#   make down             # tear it all down (volumes preserved)
#   make nuke             # tear down + drop volumes
#
# Make doesn't allow ':' in target names, so we use '-' instead of
# the doc convention 'db:bootstrap'. The shell aliases below are
# what the docs reference.

SHELL := /bin/bash
COMPOSE := docker compose

SERVICES_TS_NODE := auth-gateway identity-core fulfillment-core
SERVICES_TS_BUN  := box-office support-core payment-gateway
SERVICES_PY      := scanner-ingest
SERVICES_ALL     := $(SERVICES_TS_NODE) $(SERVICES_TS_BUN) $(SERVICES_PY)

.DEFAULT_GOAL := help

.PHONY: help
help:
	@echo 'Turnstyle backend — common targets:'
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
	  | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-20s %s\n", $$1, $$2}'

# ----- env -----
.PHONY: env
env: ## Create .env from .env.example if missing
	@if [ ! -f .env ]; then \
	  cp .env.example .env; \
	  echo '.env created from .env.example — review before running services'; \
	fi

# ----- infra -----
.PHONY: up
up: env ## Bring up postgres + redis only
	$(COMPOSE) up -d postgres redis
	@echo 'Waiting for postgres to be healthy...'
	@for i in $$(seq 1 30); do \
	  if $(COMPOSE) exec -T postgres pg_isready -U postgres >/dev/null 2>&1; then \
	    echo 'postgres is ready'; exit 0; \
	  fi; \
	  sleep 2; \
	done; \
	echo 'postgres did not become healthy in time' && exit 1

.PHONY: db-bootstrap
db-bootstrap: up ## Confirm init scripts ran (idempotent check)
	@echo 'Confirming databases exist...'
	@$(COMPOSE) exec -T postgres psql -U postgres -tAc \
	  "SELECT datname FROM pg_database WHERE datname IN ('identity_core','box_office','support_core','fulfillment_core','payment_gateway','scanner_ingest','auth_gateway') ORDER BY datname"
	@echo 'Confirming auth schema exists in platform DBs (and NOT in auth_gateway)...'
	@for db in identity_core box_office support_core fulfillment_core payment_gateway scanner_ingest; do \
	  $(COMPOSE) exec -T postgres psql -U postgres -d $$db -tAc \
	    "SELECT '$$db: ' || count(*) || ' auth.* helpers' FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth'"; \
	done
	@$(COMPOSE) exec -T postgres psql -U postgres -d auth_gateway -tAc \
	  "SELECT 'auth_gateway: ' || count(*) || ' auth.* helpers (must be 0)' FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'auth'"

.PHONY: build
build: ## Build every service image (rebuilds on source changes)
	# `compose up` does NOT rebuild images when the dockerfile
	# context changes — so a newly-generated migration or code
	# edit can silently run against a stale image. We rebuild
	# every service image before any target that spawns containers
	# from them (notably db-migrate-all, which runs the service
	# entrypoint for its migrations).
	$(COMPOSE) build

.PHONY: db-migrate-all
db-migrate-all: up build ## Run migrations for every service
	@echo '--- migrating sequelize services (as nucleus_owner) ---'
	# Sequelize services read DB_USERNAME / DB_PASSWORD from env. The
	# runtime defaults in .env are nucleus_services (so the running
	# server is RLS-bound). For migrations we override to nucleus_owner.
	$(COMPOSE) run --rm -T \
	  -e DB_USERNAME=nucleus_owner -e DB_PASSWORD=nucleus_owner_dev -e DB_NAME=identity_core \
	  identity-core    npm run db:migrate
	$(COMPOSE) run --rm -T \
	  -e DB_USERNAME=nucleus_owner -e DB_PASSWORD=nucleus_owner_dev -e DB_NAME=fulfillment_core \
	  fulfillment-core npm run db:migrate
	$(COMPOSE) run --rm -T \
	  -e AUTH_DATABASE_URL=postgresql://auth_gateway_owner:auth_gateway_owner_dev@postgres:5432/auth_gateway \
	  auth-gateway     npm run db:migrate
	@echo '--- migrating drizzle services (as nucleus_owner) ---'
	# box-office: full lifecycle (schema-core SQL → drizzle migrations →
	# post-migration grants → seed demo venue/event/tiers). Drizzle migrate
	# alone is insufficient — phase-004 grants nucleus_services its DML
	# privileges (without them every runtime query hits "permission denied
	# for table orders") and phase-005 loads the Acme Concerts demo data
	# that the integration tests reference by hard-coded UUID.
	$(COMPOSE) run --rm -T \
	  -e DATABASE_URL=postgresql://nucleus_owner:nucleus_owner_dev@postgres:5432/box_office \
	  box-office       bun run db:setup
	# support-core: full lifecycle (schema-core SQL → drizzle migrations →
	# post-migration grants + system_scan policies). Drizzle migrate alone
	# is insufficient — phase-002 creates the support_infra tables and
	# phase-004 grants nucleus_services its DML privileges. Without 004
	# the runtime container fails on the first inbound query.
	$(COMPOSE) run --rm -T \
	  -e DATABASE_URL=postgresql://nucleus_owner:nucleus_owner_dev@postgres:5432/support_core \
	  support-core     bun run db:setup:no-seed
	# payment-gateway: same reasoning. Needs phase-004 grants for runtime
	# and phase-005 seed for the demo account + API keys that tests and
	# the box-office webhook receiver depend on.
	$(COMPOSE) run --rm -T \
	  -e DATABASE_URL=postgresql://nucleus_owner:nucleus_owner_dev@postgres:5432/payment_gateway \
	  payment-gateway  bun run db:setup
	@echo '--- migrating scanner-ingest (alembic) ---'
	$(COMPOSE) run --rm -T \
	  -e DATABASE_URL=postgresql+asyncpg://nucleus_owner:nucleus_owner_dev@postgres:5432/scanner_ingest \
	  scanner-ingest   alembic upgrade head

.PHONY: db-smoke
db-smoke: up ## RLS bypass smoke check across every platform DB
	@echo '--- running RLS bypass smoke check ---'
	$(COMPOSE) exec -T \
	  -e NUCLEUS_OWNER_PASSWORD=nucleus_owner_dev \
	  -e NUCLEUS_SERVICES_PASSWORD=nucleus_services_dev \
	  postgres bash -s < infra/postgres/smoke/rls-bypass-check.sh

# ----- dev stack -----
.PHONY: dev
dev: env ## Bring up the full stack
	$(COMPOSE) up -d
	@echo 'Stack is up. Tail logs with: $(COMPOSE) logs -f'

.PHONY: wait-healthy
wait-healthy: ## Block until every service container is Up (polls docker compose ps)
	@echo 'Waiting for every service to be Up (poll loop, 120s timeout)...'
	@set -e; \
	for i in $$(seq 1 60); do \
	  restarting=$$($(COMPOSE) ps --format '{{.Name}} {{.State}}' | awk '$$2 != "running" { print $$1 }' | wc -l); \
	  if [ "$$restarting" -eq 0 ]; then \
	    echo 'All services Up.'; \
	    $(COMPOSE) ps; \
	    exit 0; \
	  fi; \
	  echo "waiting ($$restarting not yet running, attempt $$i/60)..."; \
	  sleep 2; \
	done; \
	echo 'Timed out waiting for services' >&2; \
	$(COMPOSE) ps; \
	$(COMPOSE) logs --tail=30; \
	exit 1

.PHONY: down
down: ## Stop the stack (preserve volumes)
	$(COMPOSE) down

.PHONY: nuke
nuke: ## Stop the stack AND drop volumes (forces re-init on next up)
	$(COMPOSE) down -v

# ----- seed -----
.PHONY: seed
seed: env ## Run deterministic dev seed
	# Runs on the HOST (not in a sibling container) against published
	# localhost ports. We install scripts/ deps once on first run — bun
	# is fast and idempotent, so re-runs are a no-op. The script uses
	# bun's native fetch + the pg client to write fixtures via
	# identity-core REST and direct SQL into box-office / fulfillment-core.
	@cd scripts && bun install --silent
	@cd scripts && bun seed-dev.ts

# ----- tests -----
.PHONY: test-unit
test-unit: ## Run unit tests in every service (in parallel where safe)
	# Jest (SERVICES_TS_NODE) uses --testPathIgnorePatterns; bun test
	# (SERVICES_TS_BUN) takes a positional file filter. Both end up
	# running only tests/unit.
	@set -e; for svc in $(SERVICES_TS_NODE); do \
	  echo "--- unit: $$svc ---"; \
	  ( cd services/$$svc && npm test -- --testPathIgnorePatterns=integration ) || exit 1; \
	done
	@set -e; for svc in $(SERVICES_TS_BUN); do \
	  echo "--- unit: $$svc ---"; \
	  ( cd services/$$svc && bun test tests/unit ) || exit 1; \
	done
	@echo "--- unit: scanner-ingest ---"
	@cd services/scanner-ingest && python -m pytest tests/unit -q

.PHONY: test-integration
test-integration: up db-migrate-all ## Run per-service integration suites against the live stack
	# Integration tests run on the HOST, not inside docker, so they
	# connect to postgres through the published host port (55432, set
	# in .env as POSTGRES_HOST_PORT). Both service flavours need env
	# plumbed in — Sequelize services read DB_HOST/DB_PORT/DB_NAME,
	# Drizzle services read DATABASE_URL. Each also needs the three
	# nucleus_* passwords so the three-pool clients can authenticate.
	@set -e; \
	PG_HOST=localhost; \
	PG_PORT=55432; \
	PG_OWNER_PW=nucleus_owner_dev; \
	PG_SERVICES_PW=nucleus_services_dev; \
	PG_AUTH_PW=authenticated_dev; \
	for svc in $(SERVICES_TS_NODE); do \
	  echo "--- integration: $$svc ---"; \
	  db_name=$$(echo $$svc | tr '-' '_'); \
	  ( cd services/$$svc && \
	    DB_HOST=$$PG_HOST DB_PORT=$$PG_PORT DB_NAME=$$db_name \
	    DB_USERNAME=nucleus_services DB_PASSWORD=$$PG_SERVICES_PW \
	    DB_OWNER_USERNAME=nucleus_owner DB_OWNER_PASSWORD=$$PG_OWNER_PW \
	    NUCLEUS_OWNER_PASSWORD=$$PG_OWNER_PW \
	    NUCLEUS_SERVICES_PASSWORD=$$PG_SERVICES_PW \
	    AUTHENTICATED_PASSWORD=$$PG_AUTH_PW \
	    AUTH_DATABASE_URL=postgresql://auth_gateway_owner:auth_gateway_owner_dev@$$PG_HOST:$$PG_PORT/auth_gateway \
	    RUN_INTEGRATION=1 \
	    npm test -- --testPathPattern=integration ) || exit 1; \
	done; \
	for svc in $(SERVICES_TS_BUN); do \
	  echo "--- integration: $$svc ---"; \
	  db_name=$$(echo $$svc | tr '-' '_'); \
	  ( cd services/$$svc && \
	    DATABASE_URL=postgresql://nucleus_services:$$PG_SERVICES_PW@$$PG_HOST:$$PG_PORT/$$db_name \
	    NUCLEUS_OWNER_PASSWORD=$$PG_OWNER_PW \
	    NUCLEUS_SERVICES_PASSWORD=$$PG_SERVICES_PW \
	    AUTHENTICATED_PASSWORD=$$PG_AUTH_PW \
	    bun test tests/integration ) || exit 1; \
	done
	@echo "--- integration: scanner-ingest ---"
	@cd services/scanner-ingest && python -m pytest tests/integration -q

.PHONY: test-e2e
test-e2e: dev db-migrate-all seed wait-healthy ## Run the cross-service e2e suite
	cd tests/e2e && npm install --no-audit --no-fund && npm test

.PHONY: test-e2e-cold
test-e2e-cold: nuke up db-migrate-all db-smoke dev seed wait-healthy ## Nuke + full cold start + e2e
	cd tests/e2e && npm install --no-audit --no-fund && npm test

.PHONY: test-all
test-all: test-unit test-integration test-e2e ## All tests (against existing stack)

.PHONY: test-all-cold
test-all-cold: nuke up db-migrate-all db-smoke test-integration dev seed wait-healthy ## Full cold start + every test tier (CI target)
	cd tests/e2e && npm install --no-audit --no-fund && npm test
	@$(MAKE) test-unit

# ----- convenience -----
.PHONY: psql
psql: ## Open psql against a service's DB: make psql DB=identity_core
	$(COMPOSE) exec postgres psql -U nucleus_owner -d $(DB)

.PHONY: logs
logs: ## Tail compose logs
	$(COMPOSE) logs -f
