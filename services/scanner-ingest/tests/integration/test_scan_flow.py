"""Integration: full POST /v1/scans happy path against real Postgres.

Differs from the unit-level scan tests in that it seeds the projection
state via the *real* TenantSyncService wire (the in-process pushers
in tests/mocks/), not via direct owner SQL. The point is to prove
that an end-to-end "tenant ack → ticket sync → scan" sequence works
without having to boot any other service.
"""

from __future__ import annotations

import hashlib
import uuid

import grpc
import httpx
import pytest_asyncio
from httpx import ASGITransport
from sqlalchemy import select

from app.grpc.generated import sync_pb2_grpc
from app.grpc.service.sync import TenantSyncServicer
from app.main import app
from app.sql.engine import owner_session_scope
from app.sql.schema import IdempotencyKey, Redemption, ScanAuditLog, TicketProjection
from tests.conftest import EVENT_A, TENANT_A
from tests.mocks import push_buyer, push_tenant, push_ticket


@pytest_asyncio.fixture
async def sync_stub():
    """Real TenantSyncService server for the test to push state at."""
    server = grpc.aio.server()
    sync_pb2_grpc.add_TenantSyncServiceServicer_to_server(TenantSyncServicer(), server)
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()
    channel = grpc.aio.insecure_channel(f"127.0.0.1:{port}")
    stub = sync_pb2_grpc.TenantSyncServiceStub(channel)
    try:
        yield stub
    finally:
        await channel.close()
        await server.stop(grace=0.5)


async def test_full_scan_flow_via_sync_chain(sync_stub, staff_auth_headers):
    # 1. Bring TENANT_A and a buyer to life via the sync receiver.
    await push_tenant(
        sync_stub, tenant_id=str(TENANT_A), display_name="Acme", version=1
    )
    buyer_id = uuid.uuid4()
    await push_buyer(
        sync_stub, buyer_id=str(buyer_id), email="alice@acme.test", version=1
    )

    # 2. Push a ticket projection through SyncTicket — this is the
    #    fulfillment-core leg of the chain.
    ticket_id = uuid.uuid4()
    plaintext = f"qr-{ticket_id}"
    scan_hash = hashlib.sha256(plaintext.encode("utf-8")).hexdigest()
    await push_ticket(
        sync_stub,
        ticket_id=str(ticket_id),
        tenant_id=str(TENANT_A),
        event_id=str(EVENT_A),
        buyer_id=str(buyer_id),
        scan_code_hash=scan_hash,
        status="issued",
        version=1,
    )

    # 3. Hit POST /v1/scans with a real staff JWT.
    async with httpx.AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as c:
        r = await c.post(
            "/v1/scans",
            json={"qr": plaintext, "gate": "main-gate"},
            headers=staff_auth_headers,
        )
    assert r.status_code == 200
    body = r.json()
    assert body["result"] == "accepted"
    assert body["alreadyRedeemed"] is False
    assert body["ticketId"] == str(ticket_id)
    assert body["redemptionId"] is not None

    # 4. Side effects on every relevant table.
    async with owner_session_scope() as s:
        red = (await s.execute(select(Redemption))).scalars().one()
        audit = (await s.execute(select(ScanAuditLog))).scalars().one()
        ticket = (
            await s.execute(
                select(TicketProjection).where(TicketProjection.id == ticket_id)
            )
        ).scalar_one()
        idem = (await s.execute(select(IdempotencyKey))).scalars().all()

    assert red.scanner_metadata == {"gate": "main-gate"}
    assert red.pushed_to_fulfillment_at is None  # worker not running
    assert audit.result == "accepted"
    assert ticket.status == "redeemed"
    assert len(idem) == 1
    assert idem[0].operation == "scan"
