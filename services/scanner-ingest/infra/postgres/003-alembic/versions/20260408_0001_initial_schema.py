"""initial scanner-ingest schema

Revision ID: 20260408_0001
Revises:
Create Date: 2026-04-08

Creates the full scanner-ingest schema in one shot. We're not splitting
into per-table migrations here because (a) the table set is small and
(b) scanner-ingest's tables only make sense as a unit — the redemption
write path needs all of them. Any future change should land as a new
revision file.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from app.sql.rls import (
    apply_tenant_policies,
    apply_vendor_policies,
    drop_table_policies,
)

# revision identifiers, used by Alembic.
revision = "20260408_0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tenants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="active"),
        sa.Column("version", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    apply_vendor_policies("tenants")

    op.create_table(
        "buyers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("display_name", sa.String(255), nullable=True),
        sa.Column("auth_id", sa.String(255), nullable=False, unique=True),
        sa.Column("version", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    apply_vendor_policies("buyers")

    op.create_table(
        "devices",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("venue_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("label", sa.String(128), nullable=False),
        sa.Column("bearer_token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("devices_tenant_id_idx", "devices", ["tenant_id"])
    op.create_index("devices_venue_id_idx", "devices", ["venue_id"])
    apply_tenant_policies("devices")

    op.create_table(
        "ticket_projections",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("buyer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("buyers.id"), nullable=False),
        sa.Column("scan_code_hash", sa.String(128), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("version", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ticket_projections_tenant_id_idx", "ticket_projections", ["tenant_id"])
    op.create_index("ticket_projections_event_id_idx", "ticket_projections", ["event_id"])
    op.create_index("ticket_projections_buyer_id_idx", "ticket_projections", ["buyer_id"])
    op.create_index("ticket_projections_status_idx", "ticket_projections", ["status"])
    op.create_unique_constraint(
        "ticket_projections_tenant_hash_idx", "ticket_projections", ["tenant_id", "scan_code_hash"]
    )
    apply_tenant_policies("ticket_projections")

    op.create_table(
        "redemptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("ticket_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("ticket_projections.id"), nullable=False),
        sa.Column("device_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("devices.id"), nullable=False),
        sa.Column("redeemed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("result", sa.String(32), nullable=False),
        sa.Column("scanner_metadata", postgresql.JSONB(), nullable=True),
        sa.Column("pushed_to_fulfillment_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("redemptions_tenant_id_idx", "redemptions", ["tenant_id"])
    op.create_index("redemptions_device_id_idx", "redemptions", ["device_id"])
    op.create_index("redemptions_redeemed_at_idx", "redemptions", ["redeemed_at"])
    op.create_unique_constraint("redemptions_tenant_ticket_idx", "redemptions", ["tenant_id", "ticket_id"])
    apply_tenant_policies("redemptions")

    op.create_table(
        "scan_audit_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("device_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("devices.id"), nullable=False),
        sa.Column("submitted_scan_hash", sa.String(128), nullable=False),
        sa.Column("result", sa.String(32), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("scan_audit_log_tenant_id_idx", "scan_audit_log", ["tenant_id"])
    op.create_index("scan_audit_log_device_id_idx", "scan_audit_log", ["device_id"])
    op.create_index("scan_audit_log_at_idx", "scan_audit_log", ["at"])
    apply_tenant_policies("scan_audit_log")

    op.create_table(
        "idempotency_keys",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("key", sa.String(255), nullable=False),
        sa.Column("operation", sa.String(64), nullable=False),
        sa.Column("response", postgresql.JSONB(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("idempotency_keys_tenant_id_idx", "idempotency_keys", ["tenant_id"])
    op.create_unique_constraint("idempotency_keys_tenant_key_idx", "idempotency_keys", ["tenant_id", "key"])
    apply_tenant_policies("idempotency_keys")


def downgrade() -> None:
    for table in (
        "idempotency_keys",
        "scan_audit_log",
        "redemptions",
        "ticket_projections",
        "devices",
        "buyers",
        "tenants",
    ):
        drop_table_policies(table)
        op.drop_table(table)
