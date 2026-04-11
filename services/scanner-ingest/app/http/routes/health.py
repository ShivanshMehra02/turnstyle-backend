"""GET /health — DB ping. No auth."""

from __future__ import annotations

from fastapi import APIRouter

from app.sql.engine import healthcheck

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict:
    return {"ok": await healthcheck()}
