FROM python:3.12-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends build-essential libpq-dev && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml ./
# `packages = ["app"]` in pyproject.toml means setuptools refuses to
# build an editable install without the directory existing. Create an
# empty stub here so this layer only has to be rebuilt when
# pyproject.toml changes — the real source comes in via `COPY . .`
# in the runtime stage.
RUN mkdir -p app && touch app/__init__.py
RUN pip install --no-cache-dir -e .

FROM python:3.12-slim AS runtime
WORKDIR /app
# libpq5 ships psycopg's runtime; alembic uses psycopg v3 (sync) for
# migrations, the application uses asyncpg for runtime queries.
RUN apt-get update && apt-get install -y --no-install-recommends libpq5 && rm -rf /var/lib/apt/lists/*
COPY --from=deps /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=deps /usr/local/bin /usr/local/bin
COPY . .
EXPOSE 3005 50055
# Generated proto stubs are committed under app/grpc/generated/, so the
# runtime image does NOT need grpcio-tools. Regenerate with `make proto`
# from a host with grpcio-tools installed.
HEALTHCHECK --interval=5s --timeout=3s --start-period=15s --retries=12 \
  CMD python -c "import urllib.request, sys; \
sys.exit(0 if urllib.request.urlopen('http://localhost:3005/health', timeout=2).status == 200 else 1)" \
  || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "3005"]
