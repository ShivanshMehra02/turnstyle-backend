"""Async query functions for scanner-ingest.

One module — the surface is small enough that splitting per aggregate
just slows navigation. Every function takes an `AsyncSession`; the
caller is responsible for opening it inside `session_scope()` so the
nucleus_services role and `app.tenant_id` GUC are set. Functions
NEVER set roles or GUCs themselves — that's the session_scope
contract, and breaking it is the round-1 candidate trap.

The `upsert_*` functions follow the version-guard rule from
backend/docs/architecture/STATE_SYNC.md: only apply if
`incoming.version > local.version`. They return `(applied, local_version)`
so the gRPC layer can pick the right `SyncAck.outcome`.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple

from sqlalchemy import and_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.sql.schema import (
    Buyer,
    Device,
    IdempotencyKey,
    Redemption,
    ScanAuditLog,
    Tenant,
    TicketProjection,
)


# Stable namespace UUID used by the gate-device synthesizer. Pinned so
# the same (tenant, gate) pair always lands on the same device row even
# across redeploys / DB resets.
_GATE_DEVICE_NAMESPACE = uuid.UUID("e0c2c0b6-7c0a-4f2c-8c3a-1f7f5e2b5b4a")


# ---------------- Tenants ----------------


async def upsert_tenant(
    s: AsyncSession,
    *,
    id: uuid.UUID,
    name: str,
    status: str,
    version: int,
) -> Tuple[bool, int]:
    existing = await s.get(Tenant, id)
    if existing is None:
        s.add(
            Tenant(
                id=id,
                name=name,
                status=status,
                version=version,
                synced_at=datetime.now(timezone.utc),
            )
        )
        return True, version
    if version <= existing.version:
        return False, existing.version
    existing.name = name
    existing.status = status
    existing.version = version
    existing.synced_at = datetime.now(timezone.utc)
    return True, version


async def ensure_tenant_stub(s: AsyncSession, id: uuid.UUID) -> None:
    """Insert a placeholder tenant row if missing.

    Scanner-ingest is LAST in the sync chain. SyncTicket can arrive
    before SyncTenant has caught up. The FK from ticket_projections
    -> tenants would otherwise reject the ticket. We insert a stub
    (version=0) so the ticket lands; SyncTenant later upgrades it via
    upsert_tenant's normal version-guard.
    """
    stmt = (
        pg_insert(Tenant)
        .values(id=id, name="(pending)", status="pending", version=0)
        .on_conflict_do_nothing(index_elements=["id"])
    )
    await s.execute(stmt)


async def get_tenant(s: AsyncSession, id: uuid.UUID) -> Optional[Tenant]:
    return await s.get(Tenant, id)


async def list_active_tenant_ids(s: AsyncSession) -> list[uuid.UUID]:
    """Used by the push-back worker to iterate per-tenant.

    We intentionally include *stub* tenants here. SyncTicket can race
    ahead of SyncTenant and insert a `(pending, version=0)` placeholder;
    if we filtered to only ``status='active'`` the redemption queue would
    never drain for that tenant until the later SyncTenant arrived.

    The caller opens ``session_scope(tenant_id=None)`` because
    ``tenants`` is a vendor-policy table — nucleus_services has
    unrestricted SELECT on it. See ``app/workers/pushback.py`` for the
    rationale.
    """
    stmt = select(Tenant.id)
    return list((await s.execute(stmt)).scalars().all())


# ---------------- Buyers (platform-global) ----------------


async def upsert_buyer(
    s: AsyncSession,
    *,
    id: uuid.UUID,
    email: str,
    display_name: Optional[str],
    auth_id: str,
    version: int,
) -> Tuple[bool, int]:
    existing = await s.get(Buyer, id)
    if existing is None:
        s.add(
            Buyer(
                id=id,
                email=email,
                display_name=display_name,
                auth_id=auth_id,
                version=version,
            )
        )
        return True, version
    if version <= existing.version:
        return False, existing.version
    existing.email = email
    existing.display_name = display_name
    existing.auth_id = auth_id
    existing.version = version
    return True, version


async def ensure_buyer_stub(s: AsyncSession, id: uuid.UUID) -> None:
    """Insert a placeholder buyer row if missing. Same rationale as
    ensure_tenant_stub — SyncTicket may race ahead of SyncBuyer.
    """
    stmt = (
        pg_insert(Buyer)
        .values(
            id=id,
            email=f"pending+{id}@invalid",
            display_name=None,
            auth_id=str(id),
            version=0,
        )
        .on_conflict_do_nothing(index_elements=["id"])
    )
    await s.execute(stmt)


# ---------------- Tickets ----------------


async def upsert_ticket_projection(
    s: AsyncSession,
    *,
    id: uuid.UUID,
    tenant_id: uuid.UUID,
    event_id: uuid.UUID,
    buyer_id: uuid.UUID,
    scan_code_hash: str,
    status: str,
    version: int,
    event_starts_at: Optional[datetime] = None,
    event_ends_at: Optional[datetime] = None,
    event_venue_id: Optional[uuid.UUID] = None,
) -> Tuple[bool, int]:
    existing = await s.get(TicketProjection, id)
    if existing is None:
        s.add(
            TicketProjection(
                id=id,
                tenant_id=tenant_id,
                event_id=event_id,
                buyer_id=buyer_id,
                scan_code_hash=scan_code_hash,
                status=status,
                version=version,
                event_starts_at=event_starts_at,
                event_ends_at=event_ends_at,
                event_venue_id=event_venue_id,
            )
        )
        return True, version
    if version <= existing.version:
        return False, existing.version
    # Defensive: never flip a redeemed/revoked ticket back to issued,
    # even if fulfillment-core sends a higher version with that shape.
    # That would be a fulfillment-core bug, and we'd rather drop the
    # update than corrupt the redemption invariant.
    if existing.status in ("redeemed", "revoked") and status == "issued":
        return False, existing.version
    existing.event_id = event_id
    existing.buyer_id = buyer_id
    existing.scan_code_hash = scan_code_hash
    existing.status = status
    existing.version = version
    if event_starts_at is not None:
        existing.event_starts_at = event_starts_at
    if event_ends_at is not None:
        existing.event_ends_at = event_ends_at
    if event_venue_id is not None:
        existing.event_venue_id = event_venue_id
    return True, version


async def find_ticket_for_scan(
    s: AsyncSession, tenant_id: uuid.UUID, scan_hash: str
) -> Optional[TicketProjection]:
    """Returns the projection regardless of status — caller decides
    what to do with `revoked` / `redeemed`.
    """
    stmt = select(TicketProjection).where(
        and_(
            TicketProjection.tenant_id == tenant_id,
            TicketProjection.scan_code_hash == scan_hash,
        )
    )
    return (await s.execute(stmt)).scalar_one_or_none()


# ---------------- Devices ----------------


def gate_device_id(tenant_id: uuid.UUID, gate: str) -> uuid.UUID:
    """Deterministic device id for a (tenant, gate) pair.

    Two scans from the same gate land on the same device row. This is
    the "logical scanner station" model — physical handhelds were the
    v1 design and got superseded when the staff dashboard became the
    scan UI. Pinned namespace UUID lets us regenerate the same id
    after a DB reset, which keeps redemption_id traces stable across
    test runs.
    """
    return uuid.uuid5(_GATE_DEVICE_NAMESPACE, f"{tenant_id}/{gate}")


async def ensure_device_for_gate(
    s: AsyncSession, *, tenant_id: uuid.UUID, gate: str
) -> Device:
    """Look up — or insert — the synthetic device row for a gate.

    Idempotent: ON CONFLICT touches ``last_seen_at`` and returns the
    existing row. The Device row only exists to satisfy
    ``redemptions.device_id`` NOT NULL and to give per-gate metrics a
    place to attribute scans.
    """
    did = gate_device_id(tenant_id, gate)
    now = datetime.now(timezone.utc)
    stmt = (
        pg_insert(Device)
        .values(
            id=did,
            tenant_id=tenant_id,
            venue_id=None,
            label=gate,
            bearer_token_hash=None,
            status="active",
            last_seen_at=now,
        )
        .on_conflict_do_update(
            index_elements=[Device.id],
            set_={"last_seen_at": now},
        )
    )
    await s.execute(stmt)
    row = await s.execute(select(Device).where(Device.id == did))
    return row.scalar_one()


async def get_device(s: AsyncSession, device_id: uuid.UUID) -> Optional[Device]:
    return await s.get(Device, device_id)


# ---------------- Redemptions ----------------


async def accept_redemption(
    s: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    ticket: TicketProjection,
    device_id: uuid.UUID,
    scanner_metadata: Optional[dict] = None,
) -> Tuple[Redemption, bool]:
    """Insert a redemption + flip ticket projection -> redeemed, atomically.

    Returns (redemption, was_already_redeemed). The unique constraint
    on (tenant_id, ticket_id) is the source of truth for "a ticket
    can only be redeemed once" — if two devices race the same code,
    one INSERT wins, the other gets the existing row and
    `was_already_redeemed=True`.
    """
    stmt = (
        pg_insert(Redemption)
        .values(
            tenant_id=tenant_id,
            ticket_id=ticket.id,
            device_id=device_id,
            result="accepted",
            scanner_metadata=scanner_metadata,
        )
        .on_conflict_do_nothing(constraint="redemptions_tenant_ticket_idx")
        .returning(Redemption.id)
    )
    inserted_id = (await s.execute(stmt)).scalar_one_or_none()
    if inserted_id is not None:
        # First scan wins. Flip the projection so subsequent scans
        # short-circuit on `status='redeemed'` without re-racing the
        # constraint.
        ticket.status = "redeemed"
        row = await s.execute(select(Redemption).where(Redemption.id == inserted_id))
        return row.scalar_one(), False

    # Lost the race. Return the existing row.
    existing = await s.execute(
        select(Redemption).where(
            and_(Redemption.tenant_id == tenant_id, Redemption.ticket_id == ticket.id)
        )
    )
    return existing.scalar_one(), True


async def get_redemption_by_ticket(
    s: AsyncSession, tenant_id: uuid.UUID, ticket_id: uuid.UUID
) -> Optional[Redemption]:
    stmt = select(Redemption).where(
        and_(Redemption.tenant_id == tenant_id, Redemption.ticket_id == ticket_id)
    )
    return (await s.execute(stmt)).scalar_one_or_none()


async def list_pending_pushback(
    s: AsyncSession, *, tenant_id: uuid.UUID, limit: int = 50
) -> list[Redemption]:
    """Accepted redemptions that the worker still needs to push back to
    fulfillment-core. Tenant-scoped — caller opens session_scope per
    tenant.
    """
    stmt = (
        select(Redemption)
        .where(
            and_(
                Redemption.tenant_id == tenant_id,
                Redemption.result == "accepted",
                Redemption.pushed_to_fulfillment_at.is_(None),
            )
        )
        .order_by(Redemption.redeemed_at)
        .limit(limit)
    )
    return list((await s.execute(stmt)).scalars().all())


async def mark_redemption_pushed(
    s: AsyncSession, redemption_id: uuid.UUID
) -> None:
    await s.execute(
        update(Redemption)
        .where(Redemption.id == redemption_id)
        .values(pushed_to_fulfillment_at=datetime.now(timezone.utc))
    )


# ---------------- Idempotency ----------------


async def get_idempotent_response(
    s: AsyncSession, tenant_id: uuid.UUID, key: str
) -> Optional[dict]:
    stmt = select(IdempotencyKey).where(
        and_(IdempotencyKey.tenant_id == tenant_id, IdempotencyKey.key == key)
    )
    row = (await s.execute(stmt)).scalar_one_or_none()
    if row is None:
        return None
    if row.expires_at is not None and row.expires_at < datetime.now(timezone.utc):
        return None
    return row.response


async def store_idempotent_response(
    s: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    key: str,
    operation: str,
    response: dict,
    ttl: timedelta = timedelta(hours=24),
) -> None:
    stmt = (
        pg_insert(IdempotencyKey)
        .values(
            tenant_id=tenant_id,
            key=key,
            operation=operation,
            response=response,
            expires_at=datetime.now(timezone.utc) + ttl,
        )
        .on_conflict_do_nothing(constraint="idempotency_keys_tenant_key_idx")
    )
    await s.execute(stmt)


# ---------------- Audit ----------------


async def log_scan_attempt(
    s: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    device_id: uuid.UUID,
    submitted_scan_hash: str,
    result: str,
) -> None:
    s.add(
        ScanAuditLog(
            tenant_id=tenant_id,
            device_id=device_id,
            submitted_scan_hash=submitted_scan_hash,
            result=result,
        )
    )
