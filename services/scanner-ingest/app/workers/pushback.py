"""Redemption push-back worker.

POST /v1/scans never calls fulfillment-core. Accepted redemptions land
in the local DB with ``pushed_to_fulfillment_at IS NULL``. This worker
drains them.

Tick:
  1. List active tenants under ``session_scope(tenant_id=None)``.
     The ``tenants`` table has a vendor RLS policy
     (``USING (true)`` for nucleus_services) so this read crosses
     tenants without owner bypass — see ``app/sql/rls.py``.
  2. For each tenant, list pending redemptions under
     ``session_scope(tenant_id=tid)`` (RLS-bound).
  3. For each redemption, call fulfillment.RecordRedemption with an
     idempotency key derived from the redemption id. fulfillment-core
     dedupes on its end.
  4. On success: stamp ``pushed_to_fulfillment_at``.
  5. On UNAVAILABLE: leave the row, in-memory backoff bumps.
  6. On any other error: log and skip; the row stays queued so the
     next tick can retry. We don't auto-quarantine — manual ops review
     beats silently dropping a redemption.

Idempotency key: ``pushback:{redemption_id}:1``. We don't increment
the attempt counter across worker retries because fulfillment-core's
dedupe is keyed on the full key string and incrementing would defeat
it. The "real" attempt counter on the receiving side is its own
idempotency_keys row count for this redemption.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from datetime import datetime, timezone

import structlog

from app.grpc.clients.fulfillment import (
    FulfillmentClient,
    FulfillmentError,
    FulfillmentUnavailable,
    RpcContext,
)
from app.sql import queries
from app.sql.engine import session_scope
from app.sql.schema import Redemption, TicketProjection

log = structlog.get_logger("scanner-ingest.pushback")
_wake_event: asyncio.Event | None = None


def wake_pushback_worker() -> None:
    """Nudge the loop to drain immediately after a committed scan."""
    if _wake_event is not None:
        _wake_event.set()


class _Backoff:
    """Per-redemption exponential backoff. In-memory; reset on restart.

    The redemption row IS the durable queue, so losing the in-memory
    counter on restart just means we retry the row immediately on the
    next tick — which is also what we want after a deploy.
    """

    def __init__(self, base: float = 2.0, cap: float = 60.0) -> None:
        self._base = base
        self._cap = cap
        self._next_at: dict[uuid.UUID, float] = {}
        self._attempts: dict[uuid.UUID, int] = {}

    def ready(self, rid: uuid.UUID) -> bool:
        return time.monotonic() >= self._next_at.get(rid, 0.0)

    def fail(self, rid: uuid.UUID) -> None:
        n = self._attempts.get(rid, 0) + 1
        self._attempts[rid] = n
        self._next_at[rid] = time.monotonic() + min(self._cap, self._base ** n)

    def succeed(self, rid: uuid.UUID) -> None:
        self._next_at.pop(rid, None)
        self._attempts.pop(rid, None)


async def _push_one(
    fulfillment: FulfillmentClient,
    tenant_id: uuid.UUID,
    redemption: Redemption,
    ticket: TicketProjection,
    backoff: _Backoff,
) -> bool:
    # Fixed attempt=1: we don't increment across worker retries because
    # fulfillment-core's dedupe is keyed on the full key string. If we
    # incremented, each retry would bypass the dedupe and re-execute.
    # The worker IS the only caller of this key pattern, so collisions
    # are not possible across callers.
    rpc_ctx = RpcContext(
        tenant_id=str(tenant_id),
        actor_id="system:pushback-worker",
        correlation_id=f"pushback:{redemption.id}",
        idempotency_key=f"pushback:{redemption.id}:1",
    )

    try:
        # We don't have the plaintext redemption_token (by design — we
        # only ever stored the hash). Fulfillment-core's
        # RecordRedemptionRequest exposes scan_code_hash precisely for
        # this push-back path: the handler skips the server-side hash
        # step and uses the provided hex as the lookup key directly.
        await fulfillment.record_redemption(
            scan_code_hash=ticket.scan_code_hash,
            scanner_id=str(redemption.device_id),
            event_id=str(ticket.event_id),
            scanned_at=redemption.redeemed_at or datetime.now(timezone.utc),
            ctx=rpc_ctx,
        )
    except FulfillmentUnavailable:
        backoff.fail(redemption.id)
        return False
    except FulfillmentError as e:
        log.warning(
            "pushback_failed", redemption_id=str(redemption.id), error=str(e)
        )
        backoff.fail(redemption.id)
        return False

    async with session_scope(tenant_id=str(tenant_id)) as s:
        await queries.mark_redemption_pushed(s, redemption.id)
    backoff.succeed(redemption.id)
    return True


async def _drain_tenant(
    fulfillment: FulfillmentClient,
    tenant_id: uuid.UUID,
    backoff: _Backoff,
    batch: int,
) -> tuple[int, int, int]:
    async with session_scope(tenant_id=str(tenant_id)) as s:
        pending = await queries.list_pending_pushback(
            s, tenant_id=tenant_id, limit=batch
        )
        # Eagerly load the linked ticket so we can use it after the
        # session closes (no lazy I/O outside the txn).
        ticket_ids = [r.ticket_id for r in pending]
        tickets: dict[uuid.UUID, TicketProjection] = {}
        for tid in ticket_ids:
            t = await s.get(TicketProjection, tid)
            if t is not None:
                tickets[tid] = t

    pushed = 0
    skipped = 0
    failed = 0
    for redemption in pending:
        if not backoff.ready(redemption.id):
            skipped += 1
            continue
        ticket = tickets.get(redemption.ticket_id)
        if ticket is None:
            # The FK guarantees this row exists in DB; if we couldn't
            # load it, it's a transient connection issue — skip and
            # retry next tick.
            skipped += 1
            continue
        ok = await _push_one(fulfillment, tenant_id, redemption, ticket, backoff)
        if ok:
            pushed += 1
        else:
            failed += 1
    return pushed, skipped, failed


async def run_pushback_loop(
    fulfillment: FulfillmentClient,
    *,
    interval_s: float = 10.0,
    batch: int = 50,
) -> None:
    backoff = _Backoff()
    global _wake_event
    wake_event = asyncio.Event()
    _wake_event = wake_event
    log.info("pushback_worker_start", interval_s=interval_s)
    try:
        while True:
            try:
                # tenants is a vendor-policy table — nucleus_services has
                # `USING (true)` on it, so this read crosses tenants
                # without needing owner bypass.
                async with session_scope(tenant_id=None) as s:
                    tenant_ids = await queries.list_active_tenant_ids(s)
                total_pushed = 0
                total_skipped = 0
                total_failed = 0
                for tid in tenant_ids:
                    pushed, skipped, failed = await _drain_tenant(
                        fulfillment, tid, backoff, batch
                    )
                    total_pushed += pushed
                    total_skipped += skipped
                    total_failed += failed
                log.info(
                    "pushback_tick_complete",
                    tenants_scanned=len(tenant_ids),
                    pushed=total_pushed,
                    skipped=total_skipped,
                    failed=total_failed,
                )
            except Exception as e:  # noqa: BLE001
                log.warning("pushback_tick_error", error=str(e))
            try:
                await asyncio.wait_for(wake_event.wait(), timeout=interval_s)
            except asyncio.TimeoutError:
                pass
            wake_event.clear()
    except asyncio.CancelledError:
        log.info("pushback_worker_stop")
        raise
    finally:
        if _wake_event is wake_event:
            _wake_event = None
