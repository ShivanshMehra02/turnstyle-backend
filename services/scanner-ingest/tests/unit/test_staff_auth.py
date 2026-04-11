"""Staff JWT verifier — happy path + every reject branch.

The verifier lives at ``app.lib.auth.jwt`` and is exercised through
the real ``POST /v1/scans`` route via httpx ASGI. Tokens are minted
in-process by the ``mint_staff_jwt`` fixture using the same RSA
keypair that backs the in-process JWKS server (also in conftest).

Negative paths cover every guard the verifier raises so a regression
in any branch surfaces here, not in some downstream test that
incidentally tripped over it.
"""

from __future__ import annotations


import httpx
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from httpx import ASGITransport

from app.main import app
from tests.conftest import TENANT_A, USER_A


def _client():
    return httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


def _body() -> dict:
    return {"qr": "any-qr", "gate": "gate-1"}


async def test_valid_staff_token_passes(seed_tenant_a, staff_auth_headers):
    """Happy path: signed token, valid iss/aud, staff kind, tenant
    group present. Auth passes; the request reaches the route which
    returns rejected_unknown (no ticket seeded) — that's still a 200.
    """
    async with _client() as c:
        r = await c.post("/v1/scans", json=_body(), headers=staff_auth_headers)
    assert r.status_code == 200
    assert r.json()["result"] == "rejected_unknown"


async def test_missing_authorization_header_returns_401():
    async with _client() as c:
        r = await c.post("/v1/scans", json=_body())
    assert r.status_code == 401
    assert "missing bearer" in r.json()["detail"].lower()


async def test_non_bearer_scheme_returns_401():
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": "Basic abcdef"}
        )
    assert r.status_code == 401


async def test_garbage_token_returns_401():
    async with _client() as c:
        r = await c.post(
            "/v1/scans",
            json=_body(),
            headers={"Authorization": "Bearer not-a-jwt-at-all"},
        )
    assert r.status_code == 401


async def test_expired_token_returns_401(mint_staff_jwt):
    token = mint_staff_jwt(
        user_id=str(USER_A),
        tenant_id=str(TENANT_A),
        iat_offset_s=-3600,
        exp_offset_s=-1800,
    )
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": f"Bearer {token}"}
        )
    assert r.status_code == 401


async def test_wrong_audience_returns_401(mint_staff_jwt):
    token = mint_staff_jwt(
        user_id=str(USER_A), tenant_id=str(TENANT_A), audience="someone-else"
    )
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": f"Bearer {token}"}
        )
    assert r.status_code == 401


async def test_wrong_issuer_returns_401(mint_staff_jwt):
    token = mint_staff_jwt(
        user_id=str(USER_A),
        tenant_id=str(TENANT_A),
        issuer="https://attacker.example.com",
    )
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": f"Bearer {token}"}
        )
    assert r.status_code == 401


async def test_buyer_token_returns_403(mint_staff_jwt):
    """A correctly-signed buyer-kind token must NOT be accepted at /v1/scans."""
    token = mint_staff_jwt(
        user_id=str(USER_A), tenant_id=str(TENANT_A), kind="buyer"
    )
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": f"Bearer {token}"}
        )
    assert r.status_code == 403


async def test_token_without_tenant_group_returns_403(mint_staff_jwt):
    token = mint_staff_jwt(
        user_id=str(USER_A), tenant_id=str(TENANT_A), groups=["admin", "ops"]
    )
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": f"Bearer {token}"}
        )
    assert r.status_code == 403
    assert "tenant" in r.json()["detail"].lower()


async def test_token_signed_with_wrong_key_returns_401(mint_staff_jwt):
    """Mint a token with a different RSA key. The kid still says
    "test-kid", but signature verification fails because the JWKS
    server only knows the conftest keypair.
    """
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    other_pem = other_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")

    token = mint_staff_jwt(
        user_id=str(USER_A), tenant_id=str(TENANT_A), sign_with_pem=other_pem
    )
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": f"Bearer {token}"}
        )
    assert r.status_code == 401


async def test_token_with_unknown_kid_returns_401(mint_staff_jwt):
    """A different kid → JWKS lookup miss → 401."""
    token = mint_staff_jwt(
        user_id=str(USER_A), tenant_id=str(TENANT_A), kid="unknown-kid"
    )
    async with _client() as c:
        r = await c.post(
            "/v1/scans", json=_body(), headers={"Authorization": f"Bearer {token}"}
        )
    assert r.status_code == 401
