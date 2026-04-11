"""Alembic env. Reads DATABASE_URL from environment and runs migrations
against the scanner-ingest schema.

Note on async/sync split: the application uses asyncpg via
``app/sql/engine.py`` and the docker-compose stack passes
``DATABASE_URL=postgresql+asyncpg://...`` to every container — including
the one-shot migration container that runs ``alembic upgrade head``.
Alembic itself is synchronous and asyncpg has no sync interface, so we
strip the ``+asyncpg`` driver tag and use psycopg v3 (the modern
SQLAlchemy 2.x sync dialect) for migrations only.
"""

from logging.config import fileConfig
import os

from alembic import context
from sqlalchemy import create_engine, pool

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Import all models so Base.metadata is populated before alembic runs.
from app.sql import schema  # noqa: F401,E402
from app.sql.base import Base  # noqa: E402

target_metadata = Base.metadata


def _resolve_sync_url() -> str:
    """Resolve the migration URL and force the sync psycopg driver.

    The compose stack passes ``postgresql+asyncpg://...``. Alembic is
    synchronous so we swap to ``postgresql+psycopg://...``. If the env
    var is unset we fall back to whatever the alembic.ini holds.
    """
    raw = os.environ.get("DATABASE_URL") or config.get_main_option("sqlalchemy.url") or ""
    if raw.startswith("postgresql+asyncpg://"):
        return "postgresql+psycopg://" + raw[len("postgresql+asyncpg://") :]
    if raw.startswith("postgres://"):
        return "postgresql+psycopg://" + raw[len("postgres://") :]
    if raw.startswith("postgresql://"):
        return "postgresql+psycopg://" + raw[len("postgresql://") :]
    return raw


def run_migrations_offline() -> None:
    url = _resolve_sync_url()
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = create_engine(
        _resolve_sync_url(),
        poolclass=pool.NullPool,
        future=True,
    )
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
