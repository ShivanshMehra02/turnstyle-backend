"""Staff JWT verifier.

Scanner-ingest's POST /v1/scans is called by the staff dashboard, not
a physical handheld. The staff token is issued by auth-gateway and is
byte-compatible with AWS Cognito's shape:

    sub                 : user UUID
    cognito:groups      : list[str]   ← contains "tenant:<uuid>" entries
    cognito:user_kind   : "staff" | "buyer"
    token_use           : "access"
    iss / aud           : env-controlled, validated below

Tenant scope is carried in ``cognito:groups`` as ``tenant:<uuid>`` (or
``tenant:<uuid>:role:<role>``). identity-core's ``inviteStaff`` handler
is responsible for populating that on user creation — see the
post-bootstrap changelog for the cross-service contract.

Verification is done against auth-gateway's JWKS, fetched lazily and
cached in-process for 5 minutes. The cache refreshes on a kid miss
so a key rotation doesn't blackhole the service.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Optional

import httpx
import structlog
from fastapi import HTTPException, Request, status
from jose import jwt
from jose.exceptions import JWTError

from app.config import settings

log = structlog.get_logger("scanner-ingest.jwt")

# ── JWT contract (canonical — see docs/prompts/fix/00-shared-preamble.md) ──
#
# Scanner-ingest accepts STAFF JWTs only. Buyer tokens are rejected.
#
# Staff JWT claims used:
#   sub         -> user_id (identity-core's user UUID)
#   cognito:groups -> tenant membership ("tenant:<uuid>") and roles
#                     ("tenant:<uuid>:admin", "tenant:<uuid>:agent")
#   custom:user_kind -> must be "staff"
#
# Tenant resolution: extracted from cognito:groups, NOT from a header.
# This is intentional — scanner devices authenticate with a staff token
# that encodes which tenant they belong to. There is no X-Tenant-Id
# header in the scan flow.
#
# Role restriction: only admin and agent roles are allowed to scan.
# A staff member with no scanner-eligible role gets 403.

_JWKS_CACHE_TTL_SECONDS = 300


@dataclass(frozen=True)
class StaffPrincipal:
    """Authenticated staff user with a resolved tenant scope."""

    user_id: str
    tenant_id: str
    groups: list[str]


class _JwksCache:
    """Tiny TTL + on-miss-refresh cache for the auth-gateway JWKS.

    Not thread-safe, but FastAPI runs each request in its own task on a
    single event loop so the only race is "two coroutines fetch the
    same kid concurrently" and the worst case is two HTTP fetches.
    """

    def __init__(self, url: str, ttl_seconds: int = _JWKS_CACHE_TTL_SECONDS) -> None:
        self._url = url
        self._ttl = ttl_seconds
        self._keys_by_kid: dict[str, dict[str, Any]] = {}
        self._fetched_at: float = 0.0

    async def get(self, kid: str) -> dict[str, Any]:
        if self._is_stale() or kid not in self._keys_by_kid:
            await self._refresh()
        key = self._keys_by_kid.get(kid)
        if key is None:
            log.warning("jwks_unknown_kid", kid=kid)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="invalid token",
            )
        return key

    def _is_stale(self) -> bool:
        return (time.monotonic() - self._fetched_at) > self._ttl

    async def _refresh(self) -> None:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(self._url)
            resp.raise_for_status()
            payload = resp.json()
        self._keys_by_kid = {k["kid"]: k for k in payload.get("keys", [])}
        self._fetched_at = time.monotonic()


_jwks: Optional[_JwksCache] = None


def _get_jwks() -> _JwksCache:
    global _jwks
    if _jwks is None:
        _jwks = _JwksCache(settings.auth_gateway_jwks_url)
    return _jwks


def _extract_tenant(groups: list[str]) -> Optional[str]:
    """Pull the first ``tenant:<uuid>`` entry out of cognito:groups.

    Convention: identity-core's inviteStaff handler populates groups
    with at least one ``tenant:<uuid>`` entry (and optionally
    ``tenant:<uuid>:role:<role>``). First match wins. This is the
    first place in the repo to formalize this convention — flagged in
    the post-bootstrap changelog so the identity-core agent knows the
    shape it must produce.
    """
    for g in groups:
        if g.startswith("tenant:"):
            parts = g.split(":")
            if len(parts) >= 2 and parts[1]:
                return parts[1]
    return None


_SCAN_ALLOWED_ROLES = {"admin", "agent"}


def _extract_roles(groups: list[str], tenant_id: str) -> list[str]:
    """Extract the caller's roles for the given tenant from cognito:groups.

    Groups shaped ``tenant:<uuid>:<role>`` carry per-tenant roles.
    ``platform-admin`` is treated as an implicit ``admin`` grant.
    """
    roles: list[str] = []
    prefix = f"tenant:{tenant_id}:"
    for g in groups:
        if g.startswith(prefix):
            roles.append(g[len(prefix) :])
    if "platform-admin" in groups:
        roles.append("admin")
    return roles


async def require_staff(request: Request) -> StaffPrincipal:
    """FastAPI dependency: verify the bearer token and resolve tenant.

    Raises 401 on missing/invalid signatures, expired tokens, audience
    mismatches, etc. Raises 403 if the token is valid but is not a
    staff token, or has no tenant scope.
    """
    raw = request.headers.get("authorization", "")
    if not raw.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="missing bearer"
        )
    token = raw.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="missing bearer"
        )

    try:
        header = jwt.get_unverified_header(token)
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid token"
        )
    kid = header.get("kid")
    if not kid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="missing kid"
        )

    key = await _get_jwks().get(kid)

    try:
        claims = jwt.decode(
            token,
            key,
            algorithms=[header.get("alg", "RS256")],
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
        )
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid token"
        )

    if claims.get("token_use") not in (None, "access"):
        # Refresh tokens are not JWTs in this stack but defend against
        # an upstream that ever issues an id-token-shaped credential.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="not an access token"
        )

    if claims.get("cognito:user_kind") != "staff":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="staff token required"
        )

    groups = claims.get("cognito:groups") or []
    if not isinstance(groups, list):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="malformed groups claim"
        )

    tenant_id = _extract_tenant(groups)
    if tenant_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="no tenant scope on token"
        )

    user_id = str(claims.get("sub") or "")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="missing sub"
        )

    # Viewers are read-only staff — reject them from scan endpoints.
    roles = _extract_roles(groups, tenant_id)
    if not any(r in _SCAN_ALLOWED_ROLES for r in roles):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="insufficient role for scan (admin or agent required)",
        )

    request.state.tenant_id = tenant_id
    request.state.user_id = user_id
    request.state.actor_id = f"user:{user_id}"

    return StaffPrincipal(user_id=user_id, tenant_id=tenant_id, groups=groups)


def reset_jwks_cache_for_tests() -> None:
    """Test hook: clear the in-process JWKS cache so a freshly-bound
    ``settings.auth_gateway_jwks_url`` takes effect on the next call.
    """
    global _jwks
    _jwks = None


__all__ = [
    "StaffPrincipal",
    "require_staff",
    "reset_jwks_cache_for_tests",
    "_extract_tenant",
    "_extract_roles",
]
