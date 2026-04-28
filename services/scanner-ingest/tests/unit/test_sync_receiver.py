"""TenantSyncService receiver — version-guard + late-arrival tolerance.

Runs against a real ``grpc.aio.server`` instance hosting the actual
``TenantSyncServicer``. The test side talks to it through the
upstream-pusher helpers in ``tests/mocks/`` so the wire-level shape
is exactly what identity-core / fulfillment-core push in production.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import grpc
import pytest_asyncio

from app.grpc.generated import sync_pb2, sync_pb2_grpc
from app.grpc.service.sync import TenantSyncServicer
from app.sql.engine import owner_session_scope
from app.sql.schema import Buyer, Tenant, TicketProjection
from tests.mocks import push_buyer, push_tenant, push_ticket, push_user


@pytest_asyncio.fixture
async def sync_stub():
    """Real TenantSyncService server on a free loopback port."""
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


async def test_sync_tenant_apply_then_noop_stale(sync_stub):
    tid = str(uuid.uuid4())
    r1 = await push_tenant(sync_stub, tenant_id=tid, display_name="Acme", version=1)
    assert r1.ack.outcome == sync_pb2.SyncAck.APPLIED

    r2 = await push_tenant(sync_stub, tenant_id=tid, display_name="Acme", version=1)
    assert r2.ack.outcome == sync_pb2.SyncAck.NOOP_STALE

    r3 = await push_tenant(
        sync_stub, tenant_id=tid, display_name="Acme Renamed", version=2
    )
    assert r3.ack.outcome == sync_pb2.SyncAck.APPLIED
    assert r3.ack.local_version == 2

    async with owner_session_scope() as s:
        tenant = await s.get(Tenant, uuid.UUID(tid))
    assert tenant is not None
    assert tenant.name == "Acme Renamed"
    assert tenant.version == 2


async def test_sync_user_is_noop_apply(sync_stub):
    """scanner-ingest doesn't store users, but the receiver still acks
    APPLIED with the incoming version so identity-core's chain advances.
    """
    resp = await push_user(
        sync_stub, user_id=str(uuid.uuid4()), email="x@y.test", version=7
    )
    assert resp.ack.outcome == sync_pb2.SyncAck.APPLIED
    assert resp.ack.local_version == 7


async def test_sync_ticket_inserts_tenant_and_buyer_stubs(sync_stub):
    """Late-arrival path: SyncTicket runs before SyncTenant / SyncBuyer.

    The handler stub-inserts both parents at version=0 so the FK on
    ticket_projections holds. SyncTenant / SyncBuyer arriving later
    upgrade the stub via the normal version guard.
    """
    tenant_id = str(uuid.uuid4())
    buyer_id = str(uuid.uuid4())
    ticket_id = str(uuid.uuid4())
    event_id = str(uuid.uuid4())

    r = await push_ticket(
        sync_stub,
        ticket_id=ticket_id,
        tenant_id=tenant_id,
        event_id=event_id,
        buyer_id=buyer_id,
        scan_code_hash="deadbeef" * 8,
        status="issued",
        version=1,
    )
    assert r.ack.outcome == sync_pb2.SyncAck.APPLIED

    async with owner_session_scope() as s:
        tenant = await s.get(Tenant, uuid.UUID(tenant_id))
        buyer = await s.get(Buyer, uuid.UUID(buyer_id))
        ticket = await s.get(TicketProjection, uuid.UUID(ticket_id))
    assert tenant is not None and tenant.version == 0 and tenant.status == "pending"
    assert buyer is not None and buyer.version == 0
    assert ticket is not None and ticket.status == "issued"


async def test_sync_tenant_upgrades_stub(sync_stub):
    """SyncTenant arriving after the stub from SyncTicket upgrades it."""
    tenant_id = str(uuid.uuid4())
    buyer_id = str(uuid.uuid4())
    ticket_id = str(uuid.uuid4())
    event_id = str(uuid.uuid4())

    await push_ticket(
        sync_stub,
        ticket_id=ticket_id,
        tenant_id=tenant_id,
        event_id=event_id,
        buyer_id=buyer_id,
        scan_code_hash="cafe" * 16,
        status="issued",
        version=1,
    )

    r = await push_tenant(
        sync_stub,
        tenant_id=tenant_id,
        display_name="Real Name",
        slug="real",
        status="active",
        version=5,
    )
    assert r.ack.outcome == sync_pb2.SyncAck.APPLIED

    async with owner_session_scope() as s:
        tenant = await s.get(Tenant, uuid.UUID(tenant_id))
    assert tenant.status == "active"
    assert tenant.name == "Real Name"
    assert tenant.version == 5


async def test_sync_buyer_upgrades_stub(sync_stub):
    """Same shape as tenant: SyncBuyer after the SyncTicket-inserted
    stub fills in the real email + version.
    """
    tenant_id = str(uuid.uuid4())
    buyer_id = str(uuid.uuid4())
    ticket_id = str(uuid.uuid4())
    event_id = str(uuid.uuid4())

    await push_ticket(
        sync_stub,
        ticket_id=ticket_id,
        tenant_id=tenant_id,
        event_id=event_id,
        buyer_id=buyer_id,
        scan_code_hash="bbbb" * 16,
        status="issued",
        version=1,
    )

    r = await push_buyer(
        sync_stub,
        buyer_id=buyer_id,
        email="bob@example.test",
        display_name="Bob",
        version=3,
    )
    assert r.ack.outcome == sync_pb2.SyncAck.APPLIED

    async with owner_session_scope() as s:
        buyer = await s.get(Buyer, uuid.UUID(buyer_id))
    assert buyer.email == "bob@example.test"
    assert buyer.version == 3


async def test_sync_ticket_does_not_flip_redeemed_back_to_issued(sync_stub):
    """Defensive: even with a higher version, a redeemed ticket cannot
    revert to issued. That would be a fulfillment-core bug.
    """
    tenant_id = str(uuid.uuid4())
    buyer_id = str(uuid.uuid4())
    ticket_id = str(uuid.uuid4())
    event_id = str(uuid.uuid4())

    await push_ticket(
        sync_stub,
        ticket_id=ticket_id,
        tenant_id=tenant_id,
        event_id=event_id,
        buyer_id=buyer_id,
        scan_code_hash="aaaa" * 16,
        status="redeemed",
        version=2,
    )

    r = await push_ticket(
        sync_stub,
        ticket_id=ticket_id,
        tenant_id=tenant_id,
        event_id=event_id,
        buyer_id=buyer_id,
        scan_code_hash="aaaa" * 16,
        status="issued",  # the bug we're guarding against
        version=99,
    )
    # Returns NOOP_STALE — we treat the bad transition as a no-op.
    assert r.ack.outcome == sync_pb2.SyncAck.NOOP_STALE

    async with owner_session_scope() as s:
        ticket = await s.get(TicketProjection, uuid.UUID(ticket_id))
    assert ticket.status == "redeemed"


async def test_sync_ticket_persists_event_schedule(sync_stub):
    tenant_id = str(uuid.uuid4())
    buyer_id = str(uuid.uuid4())
    ticket_id = str(uuid.uuid4())
    event_id = str(uuid.uuid4())
    venue_id = str(uuid.uuid4())
    start = datetime.now(timezone.utc)
    end = start + timedelta(hours=3)

    r = await push_ticket(
        sync_stub,
        ticket_id=ticket_id,
        tenant_id=tenant_id,
        event_id=event_id,
        buyer_id=buyer_id,
        scan_code_hash="feed" * 16,
        status="issued",
        version=1,
        event_starts_at=start,
        event_ends_at=end,
        event_venue_id=venue_id,
    )
    assert r.ack.outcome == sync_pb2.SyncAck.APPLIED

    async with owner_session_scope() as s:
        ticket = await s.get(TicketProjection, uuid.UUID(ticket_id))
    assert ticket is not None
    assert ticket.event_starts_at is not None and ticket.event_ends_at is not None
    assert ticket.event_starts_at < ticket.event_ends_at
    assert ticket.event_venue_id == uuid.UUID(venue_id)
