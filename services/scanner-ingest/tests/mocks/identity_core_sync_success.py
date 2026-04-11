"""In-process upstream-pusher that mimics identity-core's sync chain.

This is NOT a service mock — there is no server inside this file. It is
a tiny client helper that takes a stub for scanner-ingest's *real*
``TenantSyncService`` server (running in the test process) and pushes
the four identity-core-shaped messages at it:

  * ``SyncTenant``
  * ``SyncUser``
  * ``SyncMembership``
  * ``SyncBuyer``

The point is to drive scanner-ingest's real receivers without having
to boot identity-core. Tests that want to seed projection state via
the wire (rather than via direct SQL) call these helpers.

Why a real wire instead of a SQL fast-path? Because the receivers
are non-trivial — version-guard, stub-insert tolerance, vendor-policy
session — and the cheapest way to keep that logic correct under test
is to exercise it through the actual proto handlers it ships with.

Usage:

    from app.grpc.generated import sync_pb2_grpc
    import grpc

    async with grpc.aio.insecure_channel(f"127.0.0.1:{port}") as ch:
        stub = sync_pb2_grpc.TenantSyncServiceStub(ch)
        await push_tenant(stub, tenant_id="...", display_name="Acme", version=1)
        await push_buyer(stub, buyer_id="...", email="a@b.test", version=1)
"""

from __future__ import annotations

import uuid
from typing import Optional

from app.grpc.generated import common_pb2, sync_pb2, sync_pb2_grpc


def _ctx(
    *,
    tenant_id: str = "",
    actor_id: str = "service:identity-core",
    correlation_id: Optional[str] = None,
    idempotency_key: Optional[str] = None,
) -> common_pb2.RequestContext:
    return common_pb2.RequestContext(
        tenant_id=tenant_id,
        actor_id=actor_id,
        correlation_id=correlation_id or str(uuid.uuid4()),
        idempotency_key=idempotency_key or str(uuid.uuid4()),
    )


async def push_tenant(
    stub: sync_pb2_grpc.TenantSyncServiceStub,
    *,
    tenant_id: str,
    display_name: str,
    slug: str = "",
    status: str = "active",
    version: int = 1,
) -> sync_pb2.SyncTenantResponse:
    """Push a SyncTenant request at scanner-ingest's receiver.

    Mirrors identity-core's outbound shape. ``status`` defaults to
    ``"active"`` because the chain only fires *after* the tenant has
    been activated end-to-end (see backend/docs/context/03-state-sync.md).
    """
    req = sync_pb2.SyncTenantRequest(
        ctx=_ctx(tenant_id=tenant_id),
        tenant=sync_pb2.TenantProjection(
            tenant_id=tenant_id,
            display_name=display_name,
            slug=slug or display_name.lower().replace(" ", "-"),
            status=status,
            version=version,
        ),
    )
    return await stub.SyncTenant(req)


async def push_user(
    stub: sync_pb2_grpc.TenantSyncServiceStub,
    *,
    user_id: str,
    email: str,
    display_name: str = "",
    version: int = 1,
) -> sync_pb2.SyncUserResponse:
    """Push a SyncUser at the receiver.

    scanner-ingest treats this as a no-op (it doesn't store users), but
    the receiver still acks APPLIED so the upstream chain advances.
    Tests assert that behaviour through this helper.
    """
    req = sync_pb2.SyncUserRequest(
        ctx=_ctx(),
        user=sync_pb2.UserProjection(
            user_id=user_id,
            email=email,
            display_name=display_name,
            version=version,
        ),
    )
    return await stub.SyncUser(req)


async def push_membership(
    stub: sync_pb2_grpc.TenantSyncServiceStub,
    *,
    membership_id: str,
    tenant_id: str,
    user_id: str,
    roles: Optional[list[str]] = None,
    revoked: bool = False,
    version: int = 1,
) -> sync_pb2.SyncMembershipResponse:
    """Push a SyncMembership at the receiver.

    Also a no-op on the receiver — scanner-ingest never enforces RBAC
    locally; staff JWTs from auth-gateway carry the tenant scope. The
    helper exists so tests can prove the no-op ack is correct.
    """
    req = sync_pb2.SyncMembershipRequest(
        ctx=_ctx(tenant_id=tenant_id),
        membership=sync_pb2.MembershipProjection(
            membership_id=membership_id,
            tenant_id=tenant_id,
            user_id=user_id,
            roles=roles or ["staff"],
            revoked=revoked,
            version=version,
        ),
    )
    return await stub.SyncMembership(req)


async def push_buyer(
    stub: sync_pb2_grpc.TenantSyncServiceStub,
    *,
    buyer_id: str,
    email: str,
    display_name: str = "",
    version: int = 1,
) -> sync_pb2.SyncBuyerResponse:
    """Push a SyncBuyer at the receiver.

    BuyerProjection has no auth_id field on the wire — scanner-ingest's
    receiver reuses ``buyer_id`` for the local NOT NULL UNIQUE auth_id
    column. Tests that care about that fallback should assert against
    the projection row after this call returns.
    """
    req = sync_pb2.SyncBuyerRequest(
        ctx=_ctx(),
        buyer=sync_pb2.BuyerProjection(
            buyer_id=buyer_id,
            email=email,
            display_name=display_name,
            version=version,
        ),
    )
    return await stub.SyncBuyer(req)
