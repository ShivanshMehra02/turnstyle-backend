"""TenantSyncService gRPC server (Python side).

Cross-language receiver in the state-sync chain. The chain order is
identity-core → support-core → box-office → fulfillment-core →
scanner-ingest, so we are LAST. Two consequences:

1. By the time we hear about a tenant, every other service already
   has it. The contract is that identity-core flips the tenant to
   `active` only AFTER we've acked — see backend/docs/context/03-state-sync.md.

2. SyncTicket (our own extension to the chain — it's pushed by
   fulfillment-core, not identity-core) can race ahead of SyncTenant
   or SyncBuyer. We tolerate this by stub-inserting the parent rows
   instead of returning PARENT_MISSING and forcing fulfillment-core
   to retry. The stub uses version=0 so the real SyncTenant /
   SyncBuyer call later will always upgrade it via the version-guard.

Idempotency for sync RPCs is the version-guard itself. We deliberately
do NOT use the idempotency_keys table here — that table is for the
HTTP /scan path, where the client controls the key. For sync, the
client controls the version, and version *is* the dedupe story.
Replays return success with NOOP_STALE; never throw.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

import grpc

from app.grpc.generated import sync_pb2, sync_pb2_grpc
from app.sql import queries
from app.sql.engine import session_scope


def _proto_timestamp_to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _optional_proto_ts(proj: "sync_pb2.TicketProjection", field: str) -> Optional[datetime]:
    if not proj.HasField(field):  # type: ignore[arg-type]
        return None
    raw = getattr(proj, field)
    return _proto_timestamp_to_utc(raw.ToDatetime())


def _ack(outcome: int, local_version: int) -> "sync_pb2.SyncAck":
    return sync_pb2.SyncAck(outcome=outcome, local_version=local_version)


class TenantSyncServicer(sync_pb2_grpc.TenantSyncServiceServicer):
    async def SyncTenant(
        self,
        request: "sync_pb2.SyncTenantRequest",
        context: grpc.aio.ServicerContext,
    ) -> "sync_pb2.SyncTenantResponse":
        proj = request.tenant
        async with session_scope(tenant_id=None) as s:
            applied, local_version = await queries.upsert_tenant(
                s,
                id=uuid.UUID(proj.tenant_id),
                name=proj.display_name,
                status=proj.status,
                version=proj.version,
            )
        outcome = sync_pb2.SyncAck.APPLIED if applied else sync_pb2.SyncAck.NOOP_STALE
        return sync_pb2.SyncTenantResponse(ack=_ack(outcome, local_version))

    async def SyncUser(
        self,
        request: "sync_pb2.SyncUserRequest",
        context: grpc.aio.ServicerContext,
    ) -> "sync_pb2.SyncUserResponse":
        # No-op: scanner-ingest doesn't store users. We still ack
        # APPLIED so identity-core's chain advances.
        return sync_pb2.SyncUserResponse(
            ack=_ack(sync_pb2.SyncAck.APPLIED, request.user.version)
        )

    async def SyncMembership(
        self,
        request: "sync_pb2.SyncMembershipRequest",
        context: grpc.aio.ServicerContext,
    ) -> "sync_pb2.SyncMembershipResponse":
        # No-op: scanner-ingest doesn't store memberships.
        return sync_pb2.SyncMembershipResponse(
            ack=_ack(sync_pb2.SyncAck.APPLIED, request.membership.version)
        )

    async def SyncBuyer(
        self,
        request: "sync_pb2.SyncBuyerRequest",
        context: grpc.aio.ServicerContext,
    ) -> "sync_pb2.SyncBuyerResponse":
        proj = request.buyer
        async with session_scope(tenant_id=None) as s:
            applied, local_version = await queries.upsert_buyer(
                s,
                id=uuid.UUID(proj.buyer_id),
                email=proj.email,
                display_name=proj.display_name or None,
                # BuyerProjection doesn't carry auth_id; reuse buyer_id
                # so the NOT NULL UNIQUE auth_id constraint holds. The
                # field is only consulted by identity-core, never by
                # the redemption hot path, so this loses no precision.
                auth_id=proj.buyer_id,
                version=proj.version,
            )
        outcome = sync_pb2.SyncAck.APPLIED if applied else sync_pb2.SyncAck.NOOP_STALE
        return sync_pb2.SyncBuyerResponse(ack=_ack(outcome, local_version))

    async def SyncTicket(
        self,
        request: "sync_pb2.SyncTicketRequest",
        context: grpc.aio.ServicerContext,
    ) -> "sync_pb2.SyncTicketResponse":
        proj = request.ticket
        tenant_uuid = uuid.UUID(proj.tenant_id)
        # SyncTicket can race ahead of SyncTenant / SyncBuyer because
        # fulfillment-core pushes tickets the moment they're issued,
        # which is often before identity-core's chain has reached us.
        # Stub-insert the parents under the same transaction so the
        # FK on ticket_projections holds.
        venue_uuid: Optional[uuid.UUID] = None
        if proj.event_venue_id:
            venue_uuid = uuid.UUID(proj.event_venue_id)

        async with session_scope(tenant_id=str(tenant_uuid)) as s:
            await queries.ensure_tenant_stub(s, tenant_uuid)
            await queries.ensure_buyer_stub(s, uuid.UUID(proj.buyer_id))
            applied, local_version = await queries.upsert_ticket_projection(
                s,
                id=uuid.UUID(proj.ticket_id),
                tenant_id=tenant_uuid,
                event_id=uuid.UUID(proj.event_id),
                buyer_id=uuid.UUID(proj.buyer_id),
                scan_code_hash=proj.scan_code_hash,
                status=proj.status,
                version=proj.version,
                event_starts_at=_optional_proto_ts(proj, "event_starts_at"),
                event_ends_at=_optional_proto_ts(proj, "event_ends_at"),
                event_venue_id=venue_uuid,
            )
        outcome = sync_pb2.SyncAck.APPLIED if applied else sync_pb2.SyncAck.NOOP_STALE
        return sync_pb2.SyncTicketResponse(ack=_ack(outcome, local_version))


async def serve(port: int) -> grpc.aio.Server:
    server = grpc.aio.server()
    sync_pb2_grpc.add_TenantSyncServiceServicer_to_server(TenantSyncServicer(), server)
    server.add_insecure_port(f"[::]:{port}")
    await server.start()
    return server
