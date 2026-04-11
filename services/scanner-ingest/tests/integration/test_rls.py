"""RLS isolation tests under nucleus_services.

Asserts the contract that the application role NEVER sees rows from
other tenants, no matter what filter the query uses. The whole point
of RLS is that it's a safety net under buggy queries — if these
tests pass without explicit tenant filtering, it's RLS doing the work.
"""

from __future__ import annotations

import hashlib
import uuid

from sqlalchemy import select

from app.sql import queries
from app.sql.engine import owner_session_scope, session_scope
from app.sql.schema import TicketProjection
from tests.conftest import EVENT_A, TENANT_A, TENANT_B


async def test_ticket_projection_invisible_across_tenants(seed_tenant_a, seed_tenant_b):
    # Seed a ticket on tenant A as owner.
    ticket_id = uuid.uuid4()
    buyer_id = uuid.uuid4()
    scan_hash = hashlib.sha256(b"some-token").hexdigest()
    async with owner_session_scope() as s:
        await queries.upsert_buyer(
            s,
            id=buyer_id,
            email="x@y",
            display_name=None,
            auth_id=str(buyer_id),
            version=1,
        )
        await queries.upsert_ticket_projection(
            s,
            id=ticket_id,
            tenant_id=TENANT_A,
            event_id=EVENT_A,
            buyer_id=buyer_id,
            scan_code_hash=scan_hash,
            status="issued",
            version=1,
        )

    # Tenant B looks up the same scan hash — should see nothing.
    async with session_scope(tenant_id=str(TENANT_B)) as s:
        found = await queries.find_ticket_for_scan(s, TENANT_B, scan_hash)
    assert found is None

    # Even an unfiltered SELECT under tenant B's RLS context is empty.
    async with session_scope(tenant_id=str(TENANT_B)) as s:
        rows = (await s.execute(select(TicketProjection))).scalars().all()
    assert rows == []

    # Tenant A's GUC sees its row.
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        found = await queries.find_ticket_for_scan(s, TENANT_A, scan_hash)
    assert found is not None
    assert found.id == ticket_id


async def test_empty_tenant_id_returns_zero_rows(seed_tenant_a):
    """No `app.tenant_id` set → tenant policy excludes everything."""
    ticket_id = uuid.uuid4()
    buyer_id = uuid.uuid4()
    scan_hash = hashlib.sha256(b"another-token").hexdigest()
    async with owner_session_scope() as s:
        await queries.upsert_buyer(
            s, id=buyer_id, email="z@y", display_name=None, auth_id=str(buyer_id), version=1
        )
        await queries.upsert_ticket_projection(
            s,
            id=ticket_id,
            tenant_id=TENANT_A,
            event_id=EVENT_A,
            buyer_id=buyer_id,
            scan_code_hash=scan_hash,
            status="issued",
            version=1,
        )

    async with session_scope(tenant_id=None) as s:
        rows = (await s.execute(select(TicketProjection))).scalars().all()
    assert rows == []
