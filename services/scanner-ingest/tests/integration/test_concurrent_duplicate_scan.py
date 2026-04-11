"""Two gates scan the same ticket "at the same time".

Asserts the unique constraint on (tenant_id, ticket_id) is what
serializes the race, NOT application code, and that the second
gate gets a clean already-redeemed response with the SAME
redemption_id as the first.

Different gates → different idempotency anchors. So this is a
genuine concurrent race, not an idempotent replay.
"""

from __future__ import annotations

import asyncio

import httpx
from httpx import ASGITransport
from sqlalchemy import select

from app.main import app
from app.sql.engine import owner_session_scope
from app.sql.schema import Redemption


async def test_concurrent_duplicate_scan(seed_ticket_a, staff_auth_headers):
    _, plaintext, _ = seed_ticket_a

    body_a = {"qr": plaintext, "gate": "gate-a"}
    body_b = {"qr": plaintext, "gate": "gate-b"}

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as c:
        r1, r2 = await asyncio.gather(
            c.post("/v1/scans", json=body_a, headers=staff_auth_headers),
            c.post("/v1/scans", json=body_b, headers=staff_auth_headers),
        )

    j1, j2 = r1.json(), r2.json()
    results = sorted([j1["result"], j2["result"]])
    # One accepted, one already_redeemed — exact ordering depends on
    # which transaction commits first, but the set is fixed.
    assert results == ["accepted", "rejected_already_redeemed"]

    async with owner_session_scope() as s:
        rows = (await s.execute(select(Redemption))).scalars().all()
    assert len(rows) == 1

    accepted_redemption_id = str(rows[0].id)
    # Both responses point at the same redemption row.
    response_ids = {j1["redemptionId"], j2["redemptionId"]}
    assert response_ids == {accepted_redemption_id}

    # The accepted response has alreadyRedeemed=False, the other True.
    accepted = j1 if j1["result"] == "accepted" else j2
    other = j2 if accepted is j1 else j1
    assert accepted["alreadyRedeemed"] is False
    assert other["alreadyRedeemed"] is True
