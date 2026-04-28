"""POST /v1/scans — the staff dashboard redemption endpoint.

Hot path is **local only**. We never call fulfillment-core here, even
when it would be convenient. Every decision (ticket validity,
already-redeemed) hits a local table populated by the sync chain. The
push-back to fulfillment-core happens asynchronously in
``app/workers/pushback.py`` — that's the commit-first rollback pattern
applied at the redemption boundary.

Why: venue networks are flaky. The instant we couple a redemption
decision to a remote RPC we've inherited fulfillment-core's failure
modes at the gate, where they hurt most. By writing locally first
and pushing back later, the gate keeps working through a network
partition; the worker drains the queue when connectivity returns.
The unique constraint on (tenant_id, ticket_id) is the safety net
against double-redemption across gates.

Wire shape (from tests/e2e/scenarios/redemption.test.ts):
  Auth:     Bearer <staff JWT> (issued by auth-gateway)
  Request:  {qr, gate}
  Response: 200 {alreadyRedeemed, ticketId?, redemptionId?, result, correlationId}

The response carries an internal ``result`` enum
(``accepted | rejected_unknown | rejected_revoked |
rejected_already_redeemed | rejected_event_not_started |
rejected_event_ended``) on top of ``alreadyRedeemed``. The e2e
tests only read ``alreadyRedeemed`` so the extra field is harmless;
internal callers (and the staff dashboard) get the full verdict.

Idempotency anchor is ``scan:{device_id}:{scan_code_hash}``. The
``device_id`` here is the deterministic synthetic device for
``(tenant_id, gate)`` — the same gate retrying the same QR returns
the original response verbatim. A different gate scanning the same
code is NOT a replay; it follows the already-redeemed path.

Always returns HTTP 200; the verdict is in ``result`` /
``alreadyRedeemed``. Domain results are not transport errors. See
``backend/docs/architecture/GRPC_CONVENTIONS.md``.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.lib.auth.jwt import StaffPrincipal, require_staff
from app.sql import queries
from app.sql.engine import session_scope
from app.sql.schema import TicketProjection
from app.workers.pushback import wake_pushback_worker

router = APIRouter(prefix="/v1", tags=["scan"])


def _event_window_violation(
    ticket: TicketProjection, now: datetime
) -> Literal["rejected_event_not_started", "rejected_event_ended"] | None:
    """If schedule fields are set on the projection, enforce [starts, ends]."""
    if ticket.event_starts_at is not None and now < ticket.event_starts_at:
        return "rejected_event_not_started"
    if ticket.event_ends_at is not None and now > ticket.event_ends_at:
        return "rejected_event_ended"
    return None


# ---- Wire models ----


class ScanRequest(BaseModel):
    qr: str = Field(..., description="QR plaintext from the scan UI; never logged or stored.")
    gate: str = Field(
        ...,
        max_length=128,
        description="Free-form gate label, e.g. 'gate-1'. Stable per physical lane.",
    )


ScanResult = Literal[
    "accepted",
    "rejected_unknown",
    "rejected_revoked",
    "rejected_already_redeemed",
    "rejected_event_not_started",
    "rejected_event_ended",
]


class ScanResponse(BaseModel):
    # camelCase to match the e2e test contract
    alreadyRedeemed: bool = False
    ticketId: Optional[str] = None
    redemptionId: Optional[str] = None
    result: ScanResult
    correlationId: str


# ---- Route ----


@router.post("/scans", response_model=ScanResponse)
async def scan(
    body: ScanRequest,
    request: Request,
    principal: StaffPrincipal = Depends(require_staff),
) -> ScanResponse:
    tenant_uuid = uuid.UUID(principal.tenant_id)
    scan_hash = hashlib.sha256(body.qr.encode("utf-8")).hexdigest()
    correlation_id = request.headers.get("x-correlation-id") or str(uuid.uuid4())
    should_wake_pushback = False

    # Single transaction. Device upsert, idempotency check, audit log,
    # ticket lookup, redemption insert, and idem-store all commit
    # together — that's what makes the replay safe.
    async with session_scope(
        tenant_id=principal.tenant_id, user_id=principal.user_id
    ) as s:
        device = await queries.ensure_device_for_gate(s, tenant_id=tenant_uuid, gate=body.gate)
        device_uuid = device.id
        # Scan idempotency: keyed by (device_id, qr_hash). This is NOT the
        # gRPC orchestrator format ({op}:{entity_id}:{attempt_n}) — it's an
        # HTTP-layer dedupe that prevents the same QR from being scanned twice
        # on the same device. The pushback worker uses the gRPC format when
        # forwarding to fulfillment-core.
        idem_key = f"scan:{device_uuid}:{scan_hash}"

        cached = await queries.get_idempotent_response(s, tenant_uuid, idem_key)
        if cached is not None:
            if cached.get("result") == "accepted":
                ticket = await queries.find_ticket_for_scan(s, tenant_uuid, scan_hash)
                if ticket is not None and ticket.status == "redeemed":
                    existing = await queries.get_redemption_by_ticket(s, tenant_uuid, ticket.id)
                    return ScanResponse(
                        result="rejected_already_redeemed",
                        redemptionId=str(existing.id) if existing else cached.get("redemptionId"),
                        ticketId=str(ticket.id),
                        alreadyRedeemed=True,
                        correlationId=str(cached.get("correlationId") or correlation_id),
                    )
            return ScanResponse(**cached)

        ticket = await queries.find_ticket_for_scan(s, tenant_uuid, scan_hash)

        if ticket is None:
            result: ScanResult = "rejected_unknown"
            response = ScanResponse(
                result=result,
                correlationId=correlation_id,
            )
        elif ticket.status == "revoked":
            result = "rejected_revoked"
            response = ScanResponse(
                result=result,
                ticketId=str(ticket.id),
                correlationId=correlation_id,
            )
        elif ticket.status == "redeemed":
            existing = await queries.get_redemption_by_ticket(s, tenant_uuid, ticket.id)
            result = "rejected_already_redeemed"
            response = ScanResponse(
                result=result,
                redemptionId=str(existing.id) if existing else None,
                ticketId=str(ticket.id),
                alreadyRedeemed=True,
                correlationId=correlation_id,
            )
        else:
            # status == "issued"
            now = datetime.now(timezone.utc)
            window_result = _event_window_violation(ticket, now)
            if window_result is not None:
                result = window_result
                response = ScanResponse(
                    result=result,
                    ticketId=str(ticket.id),
                    correlationId=correlation_id,
                )
            else:
                redemption, was_already = await queries.accept_redemption(
                    s,
                    tenant_id=tenant_uuid,
                    ticket=ticket,
                    device_id=device_uuid,
                    scanner_metadata={"gate": body.gate},
                )
                result = "accepted" if not was_already else "rejected_already_redeemed"
                response = ScanResponse(
                    result=result,
                    redemptionId=str(redemption.id),
                    ticketId=str(ticket.id),
                    alreadyRedeemed=was_already,
                    correlationId=correlation_id,
                )
                should_wake_pushback = not was_already

        # Audit row for EVERY attempt — security ops cares about
        # rejected scans too, not just accepted ones.
        await queries.log_scan_attempt(
            s,
            tenant_id=tenant_uuid,
            device_id=device_uuid,
            submitted_scan_hash=scan_hash,
            result=result,
        )

        await queries.store_idempotent_response(
            s,
            tenant_id=tenant_uuid,
            key=idem_key,
            operation="scan",
            response=response.model_dump(mode="json"),
        )

    if should_wake_pushback:
        wake_pushback_worker()

    return response
