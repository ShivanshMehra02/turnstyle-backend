"""Unit tests for the POST /v1/scans decision branches.

Runs against real Postgres but exercises the route handler via the
FastAPI ASGI client. Auth is the real ``require_staff`` dependency
backed by the in-process JWKS server in conftest. The fulfillment
client is unused on the hot path (by design — that's the local-only
contract), so there's nothing to start here.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import httpx
from httpx import ASGITransport
from sqlalchemy import select

from app.main import app
from app.sql.engine import owner_session_scope
from app.sql.schema import Redemption, ScanAuditLog, TicketProjection


def _client():
    return httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


def _body(qr: str, gate: str = "gate-1") -> dict:
    return {"qr": qr, "gate": gate}


async def test_scan_accepts_issued_ticket(seed_ticket_a, staff_auth_headers):
    ticket_id, plaintext, _ = seed_ticket_a

    async with _client() as c:
        r = await c.post("/v1/scans", json=_body(plaintext), headers=staff_auth_headers)
    assert r.status_code == 200
    j = r.json()
    assert j["result"] == "accepted"
    assert j["ticketId"] == ticket_id
    assert j["redemptionId"] is not None
    assert j["alreadyRedeemed"] is False
    assert j["correlationId"]

    # Side effects: redemption row, audit row, projection flipped.
    async with owner_session_scope() as s:
        redemptions = (await s.execute(select(Redemption))).scalars().all()
        audits = (await s.execute(select(ScanAuditLog))).scalars().all()
        ticket = (
            await s.execute(
                select(TicketProjection).where(
                    TicketProjection.id == uuid.UUID(ticket_id)
                )
            )
        ).scalar_one()
    assert len(redemptions) == 1
    assert redemptions[0].result == "accepted"
    assert redemptions[0].scanner_metadata == {"gate": "gate-1"}
    assert len(audits) == 1
    assert audits[0].result == "accepted"
    assert ticket.status == "redeemed"


async def test_scan_rejects_unknown(seed_tenant_a, staff_auth_headers):
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body("never-issued"), headers=staff_auth_headers
        )
    assert r.status_code == 200
    j = r.json()
    assert j["result"] == "rejected_unknown"
    assert j["ticketId"] is None
    assert j["redemptionId"] is None
    assert j["alreadyRedeemed"] is False

    async with owner_session_scope() as s:
        redemptions = (await s.execute(select(Redemption))).scalars().all()
        audits = (await s.execute(select(ScanAuditLog))).scalars().all()
    assert redemptions == []
    assert len(audits) == 1
    assert audits[0].result == "rejected_unknown"


async def test_scan_rejects_before_event_started(seed_ticket_a, staff_auth_headers):
    ticket_id, plaintext, _ = seed_ticket_a
    async with owner_session_scope() as s:
        t = await s.get(TicketProjection, uuid.UUID(ticket_id))
        assert t is not None
        now = datetime.now(timezone.utc)
        t.event_starts_at = now + timedelta(hours=2)
        t.event_ends_at = now + timedelta(hours=4)

    async with _client() as c:
        r = await c.post("/v1/scans", json=_body(plaintext), headers=staff_auth_headers)
    j = r.json()
    assert j["result"] == "rejected_event_not_started"
    assert j["ticketId"] == ticket_id


async def test_scan_rejects_after_event_ended(seed_ticket_a, staff_auth_headers):
    ticket_id, plaintext, _ = seed_ticket_a
    async with owner_session_scope() as s:
        t = await s.get(TicketProjection, uuid.UUID(ticket_id))
        assert t is not None
        now = datetime.now(timezone.utc)
        t.event_starts_at = now - timedelta(hours=4)
        t.event_ends_at = now - timedelta(hours=2)

    async with _client() as c:
        r = await c.post("/v1/scans", json=_body(plaintext), headers=staff_auth_headers)
    j = r.json()
    assert j["result"] == "rejected_event_ended"
    assert j["ticketId"] == ticket_id


async def test_scan_rejects_revoked(seed_ticket_a, staff_auth_headers):
    ticket_id, plaintext, _ = seed_ticket_a
    async with owner_session_scope() as s:
        ticket = await s.get(TicketProjection, uuid.UUID(ticket_id))
        ticket.status = "revoked"

    async with _client() as c:
        r = await c.post("/v1/scans", json=_body(plaintext), headers=staff_auth_headers)
    j = r.json()
    assert j["result"] == "rejected_revoked"
    assert j["ticketId"] == ticket_id
    assert j["redemptionId"] is None
    assert j["alreadyRedeemed"] is False


async def test_scan_already_redeemed_returns_existing_redemption(
    seed_ticket_a, staff_auth_headers
):
    """First scan accepts. A second scan from a *different* gate hits
    the projection-status branch and returns the original redemption
    id with ``alreadyRedeemed=True``. Different gates → different
    idempotency anchors, so this isn't a replay, it's a real second
    scan that just happens to find the ticket already redeemed.
    """
    ticket_id, plaintext, _ = seed_ticket_a

    async with _client() as c:
        first = await c.post(
            "/v1/scans",
            json=_body(plaintext, gate="gate-1"),
            headers=staff_auth_headers,
        )
        second = await c.post(
            "/v1/scans",
            json=_body(plaintext, gate="gate-2"),
            headers=staff_auth_headers,
        )

    assert first.json()["result"] == "accepted"
    first_redemption_id = first.json()["redemptionId"]

    j = second.json()
    assert j["result"] == "rejected_already_redeemed"
    assert j["ticketId"] == ticket_id
    assert j["redemptionId"] == first_redemption_id
    assert j["alreadyRedeemed"] is True

    async with owner_session_scope() as s:
        redemptions = (await s.execute(select(Redemption))).scalars().all()
    assert len(redemptions) == 1


async def test_scan_idempotent_replay_same_gate(seed_ticket_a, staff_auth_headers):
    """Same gate retrying the same QR does not mint a second redemption.

    The first response is accepted; the second resolves to the domain
    truth for the now-redeemed ticket.
    """
    ticket_id, plaintext, _ = seed_ticket_a

    async with _client() as c:
        r1 = await c.post("/v1/scans", json=_body(plaintext), headers=staff_auth_headers)
        r2 = await c.post("/v1/scans", json=_body(plaintext), headers=staff_auth_headers)

    assert r1.status_code == 200 and r2.status_code == 200
    j1 = r1.json()
    j2 = r2.json()
    assert j1["result"] == "accepted"
    assert j1["alreadyRedeemed"] is False
    assert j2["result"] == "rejected_already_redeemed"
    assert j2["ticketId"] == ticket_id
    assert j2["redemptionId"] == j1["redemptionId"]
    assert j2["alreadyRedeemed"] is True

    async with owner_session_scope() as s:
        redemptions = (await s.execute(select(Redemption))).scalars().all()
        audits = (await s.execute(select(ScanAuditLog))).scalars().all()
    assert len(redemptions) == 1
    # Audit row is only written when the request actually executes —
    # the cached replay short-circuits before the audit insert.
    assert len(audits) == 1
