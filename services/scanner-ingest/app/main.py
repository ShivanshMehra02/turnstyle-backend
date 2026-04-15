"""scanner-ingest entrypoint.

Wires:
  * FastAPI app: POST /v1/scans, GET /health
  * gRPC TenantSyncService receiver (cross-language state-sync,
    including SyncTicket from fulfillment-core)
  * gRPC FulfillmentService client used only by the push-back worker
  * Push-back worker that drains accepted redemptions to fulfillment-core

Lifespan owns startup / shutdown of all four. uvicorn imports `app`
from this module — see the Makefile `dev` target.
"""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import AsyncIterator

import structlog
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse

from app.config import settings
from app.grpc.clients.fulfillment import FulfillmentClient
from app.grpc.service.sync import serve as serve_sync
from app.http.routes.health import router as health_router
from app.http.routes.scan import router as scan_router
from app.lib.logging.setup import configure as configure_logging
from app.sql.engine import dispose as dispose_engine
from app.workers.pushback import run_pushback_loop


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    configure_logging()
    log = structlog.get_logger("scanner-ingest")
    log.info("startup", port=settings.port, grpc_port=settings.grpc_port)

    fulfillment = FulfillmentClient()
    await fulfillment.start()
    app.state.fulfillment = fulfillment

    grpc_server = await serve_sync(settings.grpc_port)
    log.info("grpc_sync_server_started", port=settings.grpc_port)

    pushback_task = asyncio.create_task(run_pushback_loop(fulfillment))

    try:
        yield
    finally:
        pushback_task.cancel()
        try:
            await pushback_task
        except asyncio.CancelledError:
            pass
        await grpc_server.stop(grace=2.0)
        await fulfillment.close()
        await dispose_engine()
        log.info("shutdown_complete")


app = FastAPI(title="scanner-ingest", lifespan=lifespan, docs_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin.split(","),
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Tenant-Id", "X-Request-Id", "Idempotency-Key", "Accept"],
    expose_headers=["X-Request-Id"],
    allow_credentials=True,
    max_age=86400,
)

app.include_router(scan_router)
app.include_router(health_router)


@app.get("/docs", include_in_schema=False)
async def scalar_docs() -> HTMLResponse:
    return HTMLResponse(
        """
        <!DOCTYPE html>
        <html>
        <head>
            <title>scanner-ingest API Reference</title>
            <meta charset="utf-8"/>
            <meta name="viewport" content="width=device-width,initial-scale=1"/>
        </head>
        <body>
            <script id="api-reference" data-url="/openapi.json"></script>
            <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
        </body>
        </html>
        """
    )
