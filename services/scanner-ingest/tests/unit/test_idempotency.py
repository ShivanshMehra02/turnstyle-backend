"""Idempotency table semantics + cross-tenant invisibility under RLS."""

from __future__ import annotations

from datetime import timedelta


from app.sql import queries
from app.sql.engine import session_scope
from tests.conftest import TENANT_A, TENANT_B


async def test_store_and_get_roundtrip(seed_tenant_a):
    payload = {"result": "accepted"}
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        await queries.store_idempotent_response(
            s, tenant_id=TENANT_A, key="k1", operation="scan", response=payload
        )
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        got = await queries.get_idempotent_response(s, TENANT_A, "k1")
    assert got == payload


async def test_expired_key_returns_none(seed_tenant_a):
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        await queries.store_idempotent_response(
            s,
            tenant_id=TENANT_A,
            key="k-expired",
            operation="scan",
            response={"x": 1},
            ttl=timedelta(seconds=-1),
        )
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        got = await queries.get_idempotent_response(s, TENANT_A, "k-expired")
    assert got is None


async def test_duplicate_store_is_noop(seed_tenant_a):
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        await queries.store_idempotent_response(
            s, tenant_id=TENANT_A, key="k2", operation="scan", response={"v": 1}
        )
        # Second store with the same key — ON CONFLICT DO NOTHING.
        await queries.store_idempotent_response(
            s, tenant_id=TENANT_A, key="k2", operation="scan", response={"v": 2}
        )
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        got = await queries.get_idempotent_response(s, TENANT_A, "k2")
    assert got == {"v": 1}  # original wins


async def test_cross_tenant_idempotency_invisible(seed_tenant_a, seed_tenant_b):
    """idempotency_keys is RLS-protected via the tenant policy. Tenant
    A's key is invisible to tenant B even though both share the same
    underlying table.
    """
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        await queries.store_idempotent_response(
            s, tenant_id=TENANT_A, key="shared-key", operation="scan", response={"a": 1}
        )

    async with session_scope(tenant_id=str(TENANT_B)) as s:
        got = await queries.get_idempotent_response(s, TENANT_B, "shared-key")
    assert got is None
