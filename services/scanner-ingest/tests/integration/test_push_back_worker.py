"""Push-back worker drains accepted redemptions to fulfillment-core.

Both tests run the REAL ``FulfillmentClient`` against a REAL in-process
``grpc.aio.server`` (the success/failure mocks under ``tests/mocks/``).
The point is exactly to exercise the wire-level contract — status
code mapping, idempotency key passthrough — against actual gRPC
machinery, not a hand-crafted stub.
"""

from __future__ import annotations

import uuid


from app.sql import queries
from app.sql.engine import owner_session_scope
from app.sql.schema import Redemption, TicketProjection
from app.workers.pushback import _Backoff, _drain_tenant
from tests.conftest import TENANT_A


async def _seed_redemption(seed_ticket_a) -> tuple[uuid.UUID, uuid.UUID]:
    """Seed an accepted redemption + return ``(redemption_id, ticket_id)``.

    Drives the seeding through the real query layer (under owner) so
    we don't have to walk the entire scan route.
    """
    ticket_id_str, _, _ = seed_ticket_a
    ticket_uuid = uuid.UUID(ticket_id_str)

    async with owner_session_scope() as s:
        ticket = await s.get(TicketProjection, ticket_uuid)
        assert ticket is not None
        # Synthetic gate device — same shape the route uses, but seeded
        # directly so the test doesn't depend on the HTTP path.
        device = await queries.ensure_device_for_gate(
            s, tenant_id=TENANT_A, gate="worker-test"
        )
        red, _ = await queries.accept_redemption(
            s,
            tenant_id=TENANT_A,
            ticket=ticket,
            device_id=device.id,
            scanner_metadata={"gate": "worker-test"},
        )
        return red.id, ticket_uuid


async def test_worker_stamps_pushed_at_on_success(seed_tenant_a, seed_ticket_a, live_fulfillment):
    client, service = live_fulfillment
    red_id, ticket_id = await _seed_redemption(seed_ticket_a)

    backoff = _Backoff()
    await _drain_tenant(client, TENANT_A, backoff, batch=10)

    # The mock recorded exactly one RecordRedemption call.
    assert len(service.calls) == 1
    call = service.calls[0]
    assert call.ctx.idempotency_key == f"pushback:{red_id}:1"
    assert call.event_id  # event id propagated through

    async with owner_session_scope() as s:
        red = await s.get(Redemption, red_id)
    assert red.pushed_to_fulfillment_at is not None


async def test_worker_leaves_queued_on_unavailable(
    seed_tenant_a, seed_ticket_a, failing_fulfillment
):
    client, service = failing_fulfillment
    red_id, _ = await _seed_redemption(seed_ticket_a)

    backoff = _Backoff()
    await _drain_tenant(client, TENANT_A, backoff, batch=10)

    # The mock saw the call (so the request really hit the wire).
    assert len(service.calls) == 1

    async with owner_session_scope() as s:
        red = await s.get(Redemption, red_id)
    # Push-back was not stamped — row stays queued for retry.
    assert red.pushed_to_fulfillment_at is None
    # Backoff was bumped — the row will be skipped on the immediate
    # next tick, picked up after the backoff expires.
    assert backoff.ready(red_id) is False


async def test_worker_retries_after_recovery(
    seed_tenant_a, seed_ticket_a, failing_fulfillment, live_fulfillment
):
    """Failure on the first tick, success on the second. The
    redemption row stays queued and gets stamped when the dependency
    recovers.

    Note: the second drain uses a fresh ``_Backoff`` because the
    in-memory backoff would otherwise gate the row off until the
    exponential timeout expired. In production a worker restart
    achieves the same reset, which is by design.
    """
    failing_client, _ = failing_fulfillment
    success_client, _ = live_fulfillment
    red_id, _ = await _seed_redemption(seed_ticket_a)

    await _drain_tenant(failing_client, TENANT_A, _Backoff(), batch=10)
    async with owner_session_scope() as s:
        red = await s.get(Redemption, red_id)
    assert red.pushed_to_fulfillment_at is None

    await _drain_tenant(success_client, TENANT_A, _Backoff(), batch=10)
    async with owner_session_scope() as s:
        red = await s.get(Redemption, red_id)
    assert red.pushed_to_fulfillment_at is not None
