"""Async engine, session factory, and the per-request RLS context manager.

The interesting bit is `session_scope`. It opens a transaction, switches
the active role to `nucleus_services`, sets `app.tenant_id` and
`app.user_id` via `SET LOCAL` (read by the SQL helpers in
infra/postgres/002-scanner-schema-core/0001_create_core_scanner.sql),
yields a session, and commits / rolls back on exit.

Why per-transaction and not per-connection: pgbouncer in transaction
mode multiplexes connections across requests. Anything we set with
`SET` (without LOCAL) leaks across tenants. The only safe place to
set the GUCs is inside the request's transaction with `SET LOCAL`.
That's also why we can't lean on a SQLAlchemy `connect` event listener
to do this — by the time the listener fires we don't know the tenant.

Why we switch role: every other Turnstyle service uses
nucleus_services for app traffic so RLS policies key off the same
role across the stack. Owner-bypass is reserved for migrations and
test setup — the `owner_session_scope` variant exists for those, and
application code MUST NOT use it. If a query "works" without
session_scope() setting GUCs, it's almost certainly running as owner
and lying to you. Fix the test, not the query.

Owner-bypass uses a SEPARATE engine because nucleus_services has no
SET ROLE rights to nucleus_owner (deliberately — granting that would
defeat the whole point of RLS). The owner engine is built lazily from
``settings.database_url_admin`` so production containers without
DATABASE_URL_ADMIN simply never construct it. Tests set the env var.
"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app.config import settings


def _to_async_url(url: str) -> str:
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    if url.startswith("postgresql+psycopg://"):
        url = "postgresql+asyncpg://" + url[len("postgresql+psycopg://") :]
    if url.startswith("postgresql://") and "+asyncpg" not in url:
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]
    return url


def _engine_kwargs() -> dict[str, Any]:
    """Build the kwargs for ``create_async_engine``.

    The runtime container uses the default async pool. The test suite
    sets ``SQLALCHEMY_NULLPOOL=1`` (in conftest.py) so each acquire
    creates a fresh asyncpg connection bound to the *current* event
    loop. Without that, asyncpg connections opened on pytest-asyncio's
    first per-test loop leak into the second test and raise
    ``RuntimeError: ... attached to a different loop``. NullPool avoids
    that without forcing a session-scoped event loop on the test
    runner.
    """
    kwargs: dict[str, Any] = {"pool_pre_ping": True, "future": True}
    if os.environ.get("SQLALCHEMY_NULLPOOL") == "1":
        kwargs["poolclass"] = NullPool
    return kwargs


engine = create_async_engine(_to_async_url(settings.database_url), **_engine_kwargs())

SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


# Lazy owner engine. None until first use; tests / db-setup get it via
# owner_session_scope below.
_owner_engine: Optional[AsyncEngine] = None
_OwnerSessionLocal: Optional[async_sessionmaker[AsyncSession]] = None


def _get_owner_session_factory() -> async_sessionmaker[AsyncSession]:
    global _owner_engine, _OwnerSessionLocal
    if _OwnerSessionLocal is None:
        admin_url = settings.database_url_admin
        if not admin_url:
            raise RuntimeError(
                "owner_session_scope requires DATABASE_URL_ADMIN to be set "
                "(nucleus_services has no SET ROLE rights to nucleus_owner)"
            )
        _owner_engine = create_async_engine(
            _to_async_url(admin_url),
            **_engine_kwargs(),
        )
        _OwnerSessionLocal = async_sessionmaker(
            _owner_engine, expire_on_commit=False, class_=AsyncSession
        )
    return _OwnerSessionLocal


@asynccontextmanager
async def session_scope(
    tenant_id: Optional[str] = None,
    user_id: Optional[str] = None,
) -> AsyncIterator[AsyncSession]:
    """Per-request RLS-bound session.

    Pass ``tenant_id=None`` only for vendor-boundary work (the
    ``tenants`` and ``buyers`` tables — both have vendor policies that
    give nucleus_services unrestricted access). Tenant-scoped tables
    will return zero rows under tenant_id=None, which is the safe
    default if you forget to set it.
    """
    # Postgres does not accept parameter placeholders for SET LOCAL —
    # the value has to be inlined into the statement. We sanitize the
    # tenant/user ids by routing them through ``set_config()``, which
    # IS parameterizable and produces the same effect as ``SET LOCAL``
    # when called with ``is_local := true``. This keeps RLS engaged
    # without trusting the caller's string for SQL safety.
    async with SessionLocal() as session:
        async with session.begin():
            # Defensive: the runtime container is opened as
            # nucleus_services already, but if a test sets DATABASE_URL
            # to a higher-privilege role this keeps RLS engaged.
            await session.execute(text("SET LOCAL ROLE nucleus_services"))
            await session.execute(
                text("SELECT set_config('app.tenant_id', :tid, true)"),
                {"tid": tenant_id or ""},
            )
            await session.execute(
                text("SELECT set_config('app.user_id', :uid, true)"),
                {"uid": user_id or ""},
            )
            yield session


@asynccontextmanager
async def owner_session_scope() -> AsyncIterator[AsyncSession]:
    """Owner-bypass session. MIGRATIONS AND TEST SETUP ONLY.

    Application code MUST NOT call this. The whole point of RLS is
    that the app surface only sees what nucleus_services can see; if
    the only way your code works is by switching to owner, the bug is
    in the policy or the GUC, not in RLS.

    Connects through a separate engine bound to ``DATABASE_URL_ADMIN``
    because the runtime engine is bound to nucleus_services and that
    role has no SET ROLE rights to nucleus_owner.
    """
    factory = _get_owner_session_factory()
    async with factory() as session:
        async with session.begin():
            yield session


async def dispose_owner_engine_for_tests() -> None:
    """Test hook: drop the cached owner engine so the next call rebuilds
    it from the (possibly newly-set) DATABASE_URL_ADMIN env var.
    """
    global _owner_engine, _OwnerSessionLocal
    if _owner_engine is not None:
        await _owner_engine.dispose()
    _owner_engine = None
    _OwnerSessionLocal = None


async def healthcheck() -> bool:
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


async def dispose() -> None:
    await engine.dispose()
    if _owner_engine is not None:
        await _owner_engine.dispose()
