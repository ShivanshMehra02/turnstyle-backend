PYTHON ?= $(if $(wildcard $(CURDIR)/.venv/bin/python),$(CURDIR)/.venv/bin/python,python3)
PYTEST := $(PYTHON) -m pytest
PROTOC := $(PYTHON) -m grpc_tools.protoc
RUFF := $(if $(wildcard $(CURDIR)/.venv/bin/ruff),$(CURDIR)/.venv/bin/ruff,ruff)

.PHONY: dev test lint db-setup db-reset proto

proto:
	$(PROTOC) \
	  -I proto/common -I proto/client -I proto/server \
	  --python_out=app/grpc/generated \
	  --grpc_python_out=app/grpc/generated \
	  proto/common/common.proto proto/client/fulfillment.proto proto/server/sync.proto
	@touch app/grpc/generated/__init__.py

dev:
	uvicorn app.main:app --reload --port 3005

test:
	$(PYTEST)

lint:
	$(RUFF) check app tests

# Single command, fresh-db assumption. See backend/docs/architecture/DB_SETUP.md.
db-setup:
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/002-scanner-schema-core/0000_create_scanner_schema.sql
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/002-scanner-schema-core/0001_create_core_scanner.sql
	alembic upgrade head
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/004-helpers-and-grants/0002_create_rls_helpers.sql
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/004-helpers-and-grants/0003_grant_permissions.sql
	psql "$$DATABASE_URL_ADMIN" -f infra/postgres/seed/seed.sql

db-reset:
	@echo "Drop and recreate the database manually, then run 'make db-setup'."
