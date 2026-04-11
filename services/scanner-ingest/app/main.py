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


app = FastAPI(title="scanner-ingest", lifespan=lifespan)
app.include_router(scan_router)
app.include_router(health_router)
