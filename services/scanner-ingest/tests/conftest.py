"""Shared test fixtures for scanner-ingest.

The post-bootstrap pass dropped class-level mocking. Every cross-service
call in tests now travels through the real client against a real
``127.0.0.1:0`` counterparty:

* ``live_fulfillment`` / ``failing_fulfillment`` — real ``grpc.aio.server``
  instances from ``tests/mocks/``. The push-back worker tests bind a
  fresh ``FulfillmentClient`` to the returned port.

* ``mint_staff_jwt`` / ``staff_token`` — RSA keypair generated at session
  start. We spin up a stdlib HTTP server in a daemon thread that serves
  the corresponding JWKS document, then point ``settings.auth_gateway_jwks_url``
  at it. Tests can mint tokens with arbitrary claims for the negative
  paths in ``test_staff_auth.py``.

Defaults are wired so ``cd services/scanner-ingest && pytest`` works
without exporting any env vars — they're set against the compose
postgres on localhost. The runtime container's compose env still
overrides them in CI.

Fixture roles:
  * ``db_owner`` — owner-bypass session via the SEPARATE owner engine
    (nucleus_services has no SET ROLE rights to nucleus_owner). Used
    only by setup / teardown / RLS-negative tests.
  * ``db_session_a`` / ``db_session_b`` — application-shaped sessions
    under nucleus_services with ``app.tenant_id`` set, for the two
    test tenants.
"""

from __future__ import annotations

# ---- env defaults FIRST, before any app import ----
#
# pydantic-settings reads env vars at ``Settings()`` construction time,
# which happens at ``app.config`` import. The whole test file fails
# loudly if these aren't set before that import. We use setdefault so
# CI can override.
import os

# Compose maps postgres host-side to ${POSTGRES_HOST_PORT} (default
# 55432 in this repo's .env). The runtime container uses
# postgres:5432 inside the docker network; tests run from the host
# and dial localhost:55432.
_PG_HOST_PORT = os.environ.get("POSTGRES_HOST_PORT", "55432")
os.environ.setdefault(
    "DATABASE_URL",
    f"postgresql+asyncpg://nucleus_services:nucleus_services_dev@localhost:{_PG_HOST_PORT}/scanner_ingest",
)
os.environ.setdefault(
    "DATABASE_URL_ADMIN",
    f"postgresql+asyncpg://nucleus_owner:nucleus_owner_dev@localhost:{_PG_HOST_PORT}/scanner_ingest",
)
os.environ.setdefault("JWT_ISSUER", "https://auth.turnstyle.local")
os.environ.setdefault("JWT_AUDIENCE", "turnstyle")
# Placeholder — overridden at session start by the in-process JWKS
# server fixture below.
os.environ.setdefault(
    "AUTH_GATEWAY_JWKS_URL", "http://127.0.0.1:1/.well-known/jwks.json"
)
# Placeholder — the worker tests rebind FulfillmentClient to a real
# in-process server via fixtures. The lifespan-built client never sees
# traffic in tests because we don't run lifespan.
os.environ.setdefault("FULFILLMENT_CORE_GRPC_URL", "127.0.0.1:1")
# Force NullPool on both async engines so each acquire opens a fresh
# asyncpg connection bound to the *current* pytest-asyncio per-test
# loop. See app/sql/engine.py:_engine_kwargs() for the long form.
os.environ.setdefault("SQLALCHEMY_NULLPOOL", "1")

import base64
import http.server
import json
import socketserver
import threading
import time
import uuid
from typing import Any, AsyncIterator, Callable, Optional

import pytest
import pytest_asyncio
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jose import jwt as jose_jwt
from sqlalchemy import text

from app.config import settings
from app.grpc.clients.fulfillment import FulfillmentClient
from app.lib.auth.jwt import reset_jwks_cache_for_tests
from app.sql import queries
from app.sql.engine import owner_session_scope, session_scope

# Test-fixture UUIDs. Distinct from any seeded values so the suite
# doesn't accidentally rely on prod seed data.
TENANT_A = uuid.UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
TENANT_B = uuid.UUID("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")
EVENT_A = uuid.UUID("e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1")
BUYER_A = uuid.UUID("b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1")
USER_A = uuid.UUID("d1d1d1d1-d1d1-d1d1-d1d1-d1d1d1d1d1d1")


_TABLES = (
    "scan_audit_log",
    "redemptions",
    "ticket_projections",
    "devices",
    "idempotency_keys",
    "buyers",
    "tenants",
)


# ============================================================
# JWKS — RSA keypair + in-process HTTP server
# ============================================================
#
# We need scanner-ingest's real JWT verifier to validate tokens we
# mint inside the test. Spinning up an actual JWKS server (rather
# than monkey-patching the cache) is the same pattern as
# ``start_success_mock`` for fulfillment: a real wire-compatible
# counterparty over loopback. The HTTP server runs in a daemon
# thread so it survives across the asyncio test loop without
# interfering with it.


_KID = "test-kid"


def _b64u_uint(n: int) -> str:
    b = n.to_bytes((n.bit_length() + 7) // 8 or 1, "big")
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


class _JwksKeypair:
    """RSA keypair + JWKS document for the test JWT signer."""

    def __init__(self) -> None:
        self.private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        nums = self.private_key.public_key().public_numbers()
        self.jwks = {
            "keys": [
                {
                    "kty": "RSA",
                    "use": "sig",
                    "alg": "RS256",
                    "kid": _KID,
                    "n": _b64u_uint(nums.n),
                    "e": _b64u_uint(nums.e),
                }
            ]
        }
        self.private_pem = self.private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        ).decode("ascii")


def _make_jwks_handler(payload: bytes) -> type:
    class _Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 — stdlib name
            if self.path != "/.well-known/jwks.json":
                self.send_response(404)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, fmt, *args):  # silence stdlib's noisy logging
            pass

    return _Handler


@pytest.fixture(scope="session")
def jwks_keypair() -> _JwksKeypair:
    """Session-scoped RSA keypair + JWKS doc."""
    return _JwksKeypair()


@pytest.fixture(scope="session", autouse=True)
def jwks_server(jwks_keypair: _JwksKeypair) -> Any:
    """Start the in-process JWKS server and rebind settings to it.

    Autouse-session: every test gets the JWKS endpoint live, since the
    JWT verifier is module-level state and a per-test rebind would race
    with concurrent test discovery.
    """
    payload = json.dumps(jwks_keypair.jwks).encode("utf-8")
    handler = _make_jwks_handler(payload)
    server = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    settings.auth_gateway_jwks_url = f"http://127.0.0.1:{port}/.well-known/jwks.json"
    reset_jwks_cache_for_tests()

    yield server

    server.shutdown()
    server.server_close()


@pytest.fixture
def mint_staff_jwt(jwks_keypair: _JwksKeypair) -> Callable[..., str]:
    """Return a function that mints a Cognito-shaped staff JWT.

    Defaults match the happy path: staff user, current time, 5-minute
    expiry, valid issuer + audience, one ``tenant:<TENANT_A>`` group.
    Tests for the negative branches override these — wrong audience,
    expired, etc.
    """

    def _mint(
        *,
        user_id: Optional[str] = None,
        tenant_id: Optional[str] = None,
        kind: str = "staff",
        groups: Optional[list[str]] = None,
        issuer: Optional[str] = None,
        audience: Optional[str] = None,
        iat_offset_s: int = 0,
        exp_offset_s: int = 300,
        kid: Optional[str] = _KID,
        sign_with_pem: Optional[str] = None,
    ) -> str:
        now = int(time.time()) + iat_offset_s
        if groups is None:
            _tid = tenant_id or str(TENANT_A)
            groups = [f"tenant:{_tid}", f"tenant:{_tid}:admin"]
        claims: dict[str, Any] = {
            "sub": user_id or str(USER_A),
            "iss": issuer or settings.jwt_issuer,
            "aud": audience or settings.jwt_audience,
            "iat": now,
            "exp": now + exp_offset_s,
            "token_use": "access",
            "cognito:user_kind": kind,
            "cognito:groups": groups,
        }
        headers: dict[str, Any] = {}
        if kid is not None:
            headers["kid"] = kid
        return jose_jwt.encode(
            claims,
            sign_with_pem or jwks_keypair.private_pem,
            algorithm="RS256",
            headers=headers,
        )

    return _mint


@pytest.fixture
def staff_token(mint_staff_jwt: Callable[..., str]) -> str:
    """Convenience: a fresh happy-path staff token for tenant A."""
    return mint_staff_jwt(user_id=str(USER_A), tenant_id=str(TENANT_A))


@pytest.fixture
def staff_auth_headers(staff_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {staff_token}"}


# ============================================================
# DB lifecycle
# ============================================================


@pytest_asyncio.fixture(autouse=True)
async def _truncate_all() -> AsyncIterator[None]:
    """Wipe scanner-ingest tables before every test under owner role.

    Autouse so that DB-free tests still get a clean slate (cheap), but
    every DB-touching fixture below ALSO declares ``_truncate_all`` as
    an explicit dependency. Reason: pytest does not order autouse
    fixtures before same-scoped non-autouse ones; without the explicit
    dep, ``seed_tenant_a`` could run *before* the truncate and have its
    row wiped, leaving the test with an FK-violating empty tenants
    table when the route reaches ``ensure_device_for_gate``.
    """
    async with owner_session_scope() as s:
        for t in _TABLES:
            await s.execute(text(f'TRUNCATE TABLE "{t}" RESTART IDENTITY CASCADE'))
    yield
    async with owner_session_scope() as s:
        for t in _TABLES:
            await s.execute(text(f'TRUNCATE TABLE "{t}" RESTART IDENTITY CASCADE'))


@pytest_asyncio.fixture
async def db_owner(_truncate_all) -> AsyncIterator:
    async with owner_session_scope() as s:
        yield s


@pytest_asyncio.fixture
async def db_session_a(_truncate_all) -> AsyncIterator:
    async with session_scope(tenant_id=str(TENANT_A)) as s:
        yield s


@pytest_asyncio.fixture
async def db_session_b(_truncate_all) -> AsyncIterator:
    async with session_scope(tenant_id=str(TENANT_B)) as s:
        yield s


# ============================================================
# DB factories — owner-scoped seeders
# ============================================================
#
# Each seeder opens its OWN ``owner_session_scope`` and exits before
# returning. The previous shape requested ``db_owner`` (a yielded
# session), which kept the seed insert inside an open transaction
# until *after* the test body finished — so the route's
# ``nucleus_services`` session never saw the seeded rows and got an
# FK violation on the first ``ensure_device_for_gate`` call. Opening
# a fresh scope here forces a commit before the test runs.


@pytest_asyncio.fixture
async def seed_tenant_a(_truncate_all) -> uuid.UUID:
    async with owner_session_scope() as s:
        await queries.upsert_tenant(
            s, id=TENANT_A, name="Tenant A", status="active", version=1
        )
    return TENANT_A


@pytest_asyncio.fixture
async def seed_tenant_b(_truncate_all) -> uuid.UUID:
    async with owner_session_scope() as s:
        await queries.upsert_tenant(
            s, id=TENANT_B, name="Tenant B", status="active", version=1
        )
    return TENANT_B


@pytest_asyncio.fixture
async def seed_buyer_a(seed_tenant_a) -> uuid.UUID:
    async with owner_session_scope() as s:
        await queries.upsert_buyer(
            s,
            id=BUYER_A,
            email="alice@example.com",
            display_name="Alice",
            auth_id="auth|alice",
            version=1,
        )
    return BUYER_A


@pytest_asyncio.fixture
async def seed_ticket_a(seed_buyer_a) -> tuple[str, str, str]:
    """Issues a ticket projection on TENANT_A. Returns
    ``(ticket_id, scan_code_plaintext, scan_code_hash)``.
    """
    import hashlib

    ticket_id = uuid.uuid4()
    plaintext = f"qr-plain-{ticket_id}"
    scan_hash = hashlib.sha256(plaintext.encode("utf-8")).hexdigest()
    async with owner_session_scope() as s:
        await queries.upsert_ticket_projection(
            s,
            id=ticket_id,
            tenant_id=TENANT_A,
            event_id=EVENT_A,
            buyer_id=BUYER_A,
            scan_code_hash=scan_hash,
            status="issued",
            version=1,
        )
    return str(ticket_id), plaintext, scan_hash


# ============================================================
# Live fulfillment-core counterparties
# ============================================================
#
# These wire scanner-ingest's REAL ``FulfillmentClient`` against the
# real ``grpc.aio.server`` mocks under ``tests/mocks/``. The push-back
# worker tests use them to exercise both the success and the
# UNAVAILABLE paths against actual gRPC machinery — no class-level
# mocking, per the post-bootstrap rule.


@pytest_asyncio.fixture
async def live_fulfillment() -> AsyncIterator[tuple[FulfillmentClient, Any]]:
    """Yield ``(client, service)`` against the success mock.

    The service is exposed so tests can introspect ``service.calls``
    and assert which idempotency keys flowed through.
    """
    from tests.mocks import start_success_mock

    port, stop, service = await start_success_mock()
    client = FulfillmentClient(target=f"127.0.0.1:{port}")
    await client.start()
    try:
        yield client, service
    finally:
        await client.close()
        await stop()


@pytest_asyncio.fixture
async def failing_fulfillment() -> AsyncIterator[tuple[FulfillmentClient, Any]]:
    """Yield ``(client, service)`` against the UNAVAILABLE mock."""
    from tests.mocks import start_failure_mock

    port, stop, service = await start_failure_mock()
    client = FulfillmentClient(target=f"127.0.0.1:{port}")
    await client.start()
    try:
        yield client, service
    finally:
        await client.close()
        await stop()
