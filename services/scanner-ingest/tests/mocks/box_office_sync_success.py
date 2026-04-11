"""In-process upstream-pusher for the SyncTicket leg of the chain.

NAMING NOTE — the post-bootstrap prompt asked for this file under
``box_office_sync_success.py``, but the actual upstream that pushes
``SyncTicket`` is **fulfillment-core**, not box-office. Box-office
never speaks the SyncTicket RPC. The file lives at this name to
satisfy the prompt's directory shape; the contents talk to the real
upstream.

Same shape as ``identity_core_sync_success.py``: a tiny client helper
that takes a stub for scanner-ingest's real ``TenantSyncService``
server and pushes a canned ``SyncTicketRequest`` at it. Lets receiver
tests exercise the parent-stub-insert tolerance, the version guard,
and the redeemed→issued defensive guard without booting fulfillment-
core.
"""

from __future__ import annotations

import uuid
from typing import Optional

from app.grpc.generated import common_pb2, sync_pb2, sync_pb2_grpc


def _ctx(
    *,
    tenant_id: str,
    actor_id: str = "service:fulfillment-core",
    correlation_id: Optional[str] = None,
    idempotency_key: Optional[str] = None,
) -> common_pb2.RequestContext:
    return common_pb2.RequestContext(
        tenant_id=tenant_id,
        actor_id=actor_id,
        correlation_id=correlation_id or str(uuid.uuid4()),
        idempotency_key=idempotency_key or str(uuid.uuid4()),
    )


async def push_ticket(
    stub: sync_pb2_grpc.TenantSyncServiceStub,
    *,
    ticket_id: str,
    tenant_id: str,
    event_id: str,
    buyer_id: str,
    scan_code_hash: str,
    status: str = "issued",
    version: int = 1,
) -> sync_pb2.SyncTicketResponse:
    """Push a SyncTicket request at scanner-ingest's receiver.

    The receiver will stub-insert tenant + buyer parents if they don't
    exist locally yet, then upsert the ticket projection under the
    version guard. Tests can call this twice with the same version to
    prove the NOOP_STALE branch, or with status="redeemed" then
    status="issued" to prove the defensive backwards-flip guard.
    """
    req = sync_pb2.SyncTicketRequest(
        ctx=_ctx(tenant_id=tenant_id),
        ticket=sync_pb2.TicketProjection(
            ticket_id=ticket_id,
            tenant_id=tenant_id,
            event_id=event_id,
            buyer_id=buyer_id,
            scan_code_hash=scan_code_hash,
            status=status,
            version=version,
        ),
    )
    return await stub.SyncTicket(req)
