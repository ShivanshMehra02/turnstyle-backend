"""relax devices: nullable bearer + venue, drop unique constraint

Revision ID: 20260408_0002
Revises: 20260408_0001
Create Date: 2026-04-08

The post-bootstrap pivot replaces the "physical handheld bearer" model
with a logical-station model: a device row is auto-created on first
scan from a given (tenant_id, gate) pair, with a deterministic uuid5.
The synthetic gate-device has no bearer token and no upstream venue
record yet, so the schema needs both columns nullable. The unique
constraint on bearer_token_hash also has to go because every gate-
device leaves it NULL.

The Device row survives in the schema purely to keep
``redemptions.device_id`` non-null and to give the staff dashboard a
place to attribute scans for audit and per-gate metrics.
"""

from __future__ import annotations

from alembic import op


revision = "20260408_0002"
down_revision = "20260408_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("devices", "bearer_token_hash", nullable=True)
    # The unique constraint name follows alembic's auto-generated
    # convention from the initial migration's `unique=True` flag.
    op.drop_constraint("devices_bearer_token_hash_key", "devices", type_="unique")
    op.alter_column("devices", "venue_id", nullable=True)


def downgrade() -> None:
    op.alter_column("devices", "venue_id", nullable=False)
    op.create_unique_constraint(
        "devices_bearer_token_hash_key", "devices", ["bearer_token_hash"]
    )
    op.alter_column("devices", "bearer_token_hash", nullable=False)
