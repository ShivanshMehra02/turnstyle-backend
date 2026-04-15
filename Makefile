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
#   make wait-healthy     # block until every container is running / healthy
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
SCANNER_INGEST_DIR := services/scanner-ingest
SCANNER_INGEST_VENV := $(SCANNER_INGEST_DIR)/.venv
SCANNER_INGEST_PYTHON := $(SCANNER_INGEST_VENV)/bin/python
SCANNER_INGEST_PYTHON_ABS := $(abspath $(SCANNER_INGEST_PYTHON))
SCANNER_INGEST_STAMP := $(SCANNER_INGEST_VENV)/.deps-installed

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
dev: env db-migrate-all ## Full spin-up: build, migrate, start, wait, seed
	$(COMPOSE) up -d
	@echo 'Stack is up. Tail logs with: $(COMPOSE) logs -f'
	@$(MAKE) wait-healthy
	@$(MAKE) seed

.PHONY: wait-healthy
wait-healthy: ## Block until every service is running / healthy where checks exist
	@echo 'Waiting for every service to be running (and healthy where checks exist)...'
	@set -e; \
	for i in $$(seq 1 60); do \
	  status_lines="$$($(COMPOSE) ps --format '{{.Name}}|{{.State}}|{{.Health}}')"; \
	  pending="$$( \
	    printf '%s\n' "$$status_lines" | \
	    awk -F'|' '$$2 != "running" || ($$3 != "" && $$3 != "healthy") { print $$1 " (" $$2 ($$3 != "" ? ", " $$3 : "") ")" }' \
	  )"; \
	  if [ -z "$$pending" ]; then \
	    echo 'All services running / healthy.'; \
	    $(COMPOSE) ps; \
	    exit 0; \
	  fi; \
	  count=$$(printf '%s\n' "$$pending" | sed '/^$$/d' | wc -l | tr -d ' '); \
	  echo "waiting ($$count still pending, attempt $$i/60)..."; \
	  sleep 2; \
	done; \
	echo 'Timed out waiting for services to become running / healthy:' >&2; \
	printf '%s\n' "$$pending" >&2; \
	$(COMPOSE) ps; \
	$(COMPOSE) logs --tail=30; \
	exit 1

.PHONY: refresh-apps
refresh-apps: ## Recreate app containers so runtime caches match the current DB state
	$(COMPOSE) up -d --force-recreate $(SERVICES_ALL)
	@$(MAKE) wait-healthy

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

.PHONY: seed-detail
seed-detail: seed ## Populate a richly filled stack (3 extra tenants, ~10 events, ~10 buyers, ~30 orders)
	# Layered on top of `seed`: preserves the Acme/Spring Showcase fixture
	# the e2e suite depends on, then adds Nightshade Records, Harbor Theatre,
	# and Giggle Lounge with their events, buyers, and orders across a mix
	# of statuses (issued, refunded, payment_failed, awaiting_payment).
	# Idempotent — re-running clears prior detail-seed state scoped by
	# the three new tenant ids, then re-inserts.
	@cd scripts && bun seed-detail.ts

# ----- local Python tooling -----
$(SCANNER_INGEST_STAMP): $(SCANNER_INGEST_DIR)/pyproject.toml
	@if [ ! -x "$(SCANNER_INGEST_PYTHON_ABS)" ]; then \
	  echo 'Creating scanner-ingest virtualenv...'; \
	  python3 -m venv "$(SCANNER_INGEST_VENV)"; \
	fi
	@"$(SCANNER_INGEST_PYTHON_ABS)" -m pip install --disable-pip-version-check --quiet --upgrade pip
	@cd "$(SCANNER_INGEST_DIR)" && "$(SCANNER_INGEST_PYTHON_ABS)" -m pip install --disable-pip-version-check --quiet --editable '.[dev]'
	@touch "$(SCANNER_INGEST_STAMP)"

.PHONY: scanner-ingest-test-env
scanner-ingest-test-env: $(SCANNER_INGEST_STAMP) ## Ensure scanner-ingest host test venv exists

# ----- tests -----
.PHONY: test-unit
test-unit: ## Run unit tests in every service (in parallel where safe)
	# Jest (SERVICES_TS_NODE) uses --testPathIgnorePatterns; bun test
	# (SERVICES_TS_BUN) takes a positional file filter. Both end up
	# running only tests/unit.
	@set -e; for svc in $(SERVICES_TS_NODE); do \
	  echo "--- unit: $$svc ---"; \
	  ( cd services/$$svc && npm test -- --runInBand --testPathIgnorePatterns=integration ) || exit 1; \
	done
	@set -e; for svc in $(SERVICES_TS_BUN); do \
	  echo "--- unit: $$svc ---"; \
	  ( cd services/$$svc && bun test tests/unit ) || exit 1; \
	done
	@$(MAKE) scanner-ingest-test-env
	@echo "--- unit: scanner-ingest ---"
	@cd "$(SCANNER_INGEST_DIR)" && "$(SCANNER_INGEST_PYTHON_ABS)" -m pytest tests/unit -q

.PHONY: test-integration
test-integration: up db-migrate-all ## Run per-service integration suites against the live stack
	# Integration tests run on the HOST, not inside docker, so they
	# connect through the published host ports from .env. Both service
	# flavours need env plumbed in — Sequelize services read
	# DB_HOST/DB_PORT/DB_NAME, Drizzle services read DATABASE_URL, and
	# payment-gateway's worker-backed paths also need REDIS_URL. Each
	# service also needs the three nucleus_* passwords so the three-pool
	# clients can authenticate.
	@set -e; \
	PG_HOST=localhost; \
	PG_PORT=$$(awk -F= '/^POSTGRES_HOST_PORT=/{print $$2}' .env 2>/dev/null | tail -n1); \
	if [ -n "$$PG_PORT" ]; then :; else PG_PORT=55432; fi; \
	REDIS_PORT=$$(awk -F= '/^REDIS_HOST_PORT=/{print $$2}' .env 2>/dev/null | tail -n1); \
	if [ -n "$$REDIS_PORT" ]; then :; else REDIS_PORT=6379; fi; \
	REDIS_URL=redis://localhost:$$REDIS_PORT; \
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
	    npm test -- --runInBand --testPathPattern=integration ) || exit 1; \
	done; \
	for svc in $(SERVICES_TS_BUN); do \
	  echo "--- integration: $$svc ---"; \
	  db_name=$$(echo $$svc | tr '-' '_'); \
	  if [ "$$svc" = "payment-gateway" ]; then \
	    ( cd services/$$svc && \
	      for test_file in $$(rg --files tests/integration -g '*.test.ts' | sort); do \
	        DATABASE_URL=postgresql://nucleus_services:$$PG_SERVICES_PW@$$PG_HOST:$$PG_PORT/$$db_name \
	        REDIS_URL=$$REDIS_URL \
	        NUCLEUS_OWNER_PASSWORD=$$PG_OWNER_PW \
	        NUCLEUS_SERVICES_PASSWORD=$$PG_SERVICES_PW \
	        AUTHENTICATED_PASSWORD=$$PG_AUTH_PW \
	        bun test "$$test_file" || exit 1; \
	      done \
	    ) || exit 1; \
	  else \
	    ( cd services/$$svc && \
	      DATABASE_URL=postgresql://nucleus_services:$$PG_SERVICES_PW@$$PG_HOST:$$PG_PORT/$$db_name \
	      REDIS_URL=$$REDIS_URL \
	      NUCLEUS_OWNER_PASSWORD=$$PG_OWNER_PW \
	      NUCLEUS_SERVICES_PASSWORD=$$PG_SERVICES_PW \
	      AUTHENTICATED_PASSWORD=$$PG_AUTH_PW \
	      bun test tests/integration ) || exit 1; \
	  fi; \
	done
	@$(MAKE) scanner-ingest-test-env
	@echo "--- integration: scanner-ingest ---"
	@cd "$(SCANNER_INGEST_DIR)" && "$(SCANNER_INGEST_PYTHON_ABS)" -m pytest tests/integration -q

.PHONY: test-e2e
test-e2e: dev refresh-apps ## Run the cross-service e2e suite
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
