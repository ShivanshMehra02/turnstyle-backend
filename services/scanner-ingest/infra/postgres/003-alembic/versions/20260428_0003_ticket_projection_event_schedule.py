"""ticket_projections: event window + venue for gate-time checks

Revision ID: 20260428_0003
Revises: 20260408_0002
Create Date: 2026-04-28

Fulfillment-core pushes event_starts_at / event_ends_at / event_venue_id on
SyncTicket so scanner-ingest can reject scans outside the event window
without an RPC.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20260428_0003"
down_revision = "20260408_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "ticket_projections",
        sa.Column("event_starts_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "ticket_projections",
        sa.Column("event_ends_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "ticket_projections",
        sa.Column("event_venue_id", postgresql.UUID(as_uuid=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("ticket_projections", "event_venue_id")
    op.drop_column("ticket_projections", "event_ends_at")
    op.drop_column("ticket_projections", "event_starts_at")
