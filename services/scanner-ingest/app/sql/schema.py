"""SQLAlchemy models for scanner-ingest.

Scanner-ingest owns the redemption write path: a venue scanner POSTs a
scan code, we validate it, write a redemption row, and (best-effort)
push the redemption back to fulfillment-core via gRPC.

Core invariants:
- The (tenant_id, scan_code_hash) pair is unique. A duplicate scan with
  the same hash is treated as a re-scan and returns the original
  redemption row — that's the idempotency contract scanners depend on
  when they retry over flaky venue wifi.
- We only ever HASH the scan code; the plaintext lives in the QR JWT
  the buyer's wallet renders, and we re-hash on receipt to compare.
- Tickets/buyers/events are *projections* synced via TenantSyncService
  (cross-language gRPC). Scanner-ingest never queries fulfillment-core
  on the hot path — every lookup hits a local table.

RLS: every tenant-scoped table has the same three-policy template
applied in alembic via raw SQL (matching the Sequelize/Drizzle services).
The helper lives in `app.sql.rls`.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.sql.base import Base


class Tenant(Base):
    """Local projection of identity-core tenants. Updated via SyncTenant."""

    __tablename__ = "tenants"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    version: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class Buyer(Base):
    """Global projection (no tenant_id). Used for the 'who redeemed?' lookup."""

    __tablename__ = "buyers"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    display_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    auth_id: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    version: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class Device(Base):
    """A logical scanner station. One row per (tenant, gate) pair.

    The original design (init prompt) called for a physical handheld
    that bootstrapped via /devices/register and authenticated with a
    long-lived bearer token. The post-bootstrap pivot dropped that:
    the staff dashboard is now the scan UI, so the "device" is really
    a gate label and the row is auto-created on first scan from a
    given (tenant, gate) pair via ``ensure_device_for_gate``.

    The row survives in the schema purely to keep
    ``redemptions.device_id`` non-null and to give security ops a
    place to attribute scans for per-gate metrics. ``bearer_token_hash``
    and ``venue_id`` are nullable for synthetic gate-devices and the
    bearer-hash UNIQUE constraint is gone (see migration 0002).
    """

    __tablename__ = "devices"
    __table_args__ = (
        Index("devices_tenant_id_idx", "tenant_id"),
        Index("devices_venue_id_idx", "venue_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id"), nullable=False
    )
    venue_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    label: Mapped[str] = mapped_column(String(128), nullable=False)
    bearer_token_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    last_seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class TicketProjection(Base):
    """Local projection of fulfillment-core.tickets, narrowed to what the
    redemption path needs. Synced via TenantSyncService when a ticket is
    issued / revoked. We store the scan_code_hash so we can look up by
    hash without an RPC.
    """

    __tablename__ = "ticket_projections"
    __table_args__ = (
        UniqueConstraint("tenant_id", "scan_code_hash", name="ticket_projections_tenant_hash_idx"),
        Index("ticket_projections_event_id_idx", "event_id"),
        Index("ticket_projections_buyer_id_idx", "buyer_id"),
        Index("ticket_projections_status_idx", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id"), nullable=False
    )
    event_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("buyers.id"), nullable=False
    )
    scan_code_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    # 'issued' | 'revoked' | 'redeemed' — kept in lockstep with fulfillment-core
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    version: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    # Event schedule (from fulfillment sync). When set, /scan enforces window.
    event_starts_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    event_ends_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    event_venue_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    redemptions: Mapped[list["Redemption"]] = relationship(back_populates="ticket")


class Redemption(Base):
    """One row per accepted scan. The unique constraint on
    (tenant_id, ticket_id) is what enforces 'a ticket can only be
    redeemed once' at the database level — application code is allowed
    to be wrong, the DB is the source of truth.

    A duplicate scan returns the *existing* row instead of creating a
    new one (idempotent re-scan). The result enum on the response
    distinguishes 'accepted' from 'already_redeemed'.
    """

    __tablename__ = "redemptions"
    __table_args__ = (
        UniqueConstraint("tenant_id", "ticket_id", name="redemptions_tenant_ticket_idx"),
        Index("redemptions_tenant_id_idx", "tenant_id"),
        Index("redemptions_device_id_idx", "device_id"),
        Index("redemptions_redeemed_at_idx", "redeemed_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id"), nullable=False
    )
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ticket_projections.id"), nullable=False
    )
    device_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("devices.id"), nullable=False
    )
    redeemed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # 'accepted' | 'rejected_revoked' | 'rejected_already_redeemed' | 'rejected_unknown'
    result: Mapped[str] = mapped_column(String(32), nullable=False)
    # Whatever the scanner sent us — gate id, lane, operator id, etc.
    scanner_metadata: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)
    # Set when we successfully pushed the redemption back to fulfillment-core.
    pushed_to_fulfillment_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    ticket: Mapped[TicketProjection] = relationship(back_populates="redemptions")


class ScanAuditLog(Base):
    """Every scan attempt, accepted or not. Append-only.

    Distinct from `redemptions` because we want a record of REJECTED
    scans too — security ops cares about 'someone tried 200 unknown
    QR codes at gate 4 in 30 seconds'.
    """

    __tablename__ = "scan_audit_log"
    __table_args__ = (
        Index("scan_audit_log_tenant_id_idx", "tenant_id"),
        Index("scan_audit_log_device_id_idx", "device_id"),
        Index("scan_audit_log_at_idx", "at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id"), nullable=False
    )
    device_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("devices.id"), nullable=False
    )
    # Hash of whatever the scanner sent. We never store the plaintext.
    submitted_scan_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    # 'accepted' | 'rejected_revoked' | 'rejected_already_redeemed' | 'rejected_unknown'
    result: Mapped[str] = mapped_column(String(32), nullable=False)
    at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class IdempotencyKey(Base):
    """Mirror of fulfillment-core's idempotency_keys table. Scanner-ingest
    is on the receiving end of /scan retries from flaky venue networks,
    so we store the response and replay it verbatim on dup keys.
    """

    __tablename__ = "idempotency_keys"
    __table_args__ = (
        UniqueConstraint("tenant_id", "key", name="idempotency_keys_tenant_key_idx"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    key: Mapped[str] = mapped_column(String(255), nullable=False)
    operation: Mapped[str] = mapped_column(String(64), nullable=False)
    response: Mapped[dict] = mapped_column(JSONB, nullable=False)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


__all__ = [
    "Base",
    "Tenant",
    "Buyer",
    "Device",
    "TicketProjection",
    "Redemption",
    "ScanAuditLog",
    "IdempotencyKey",
]
