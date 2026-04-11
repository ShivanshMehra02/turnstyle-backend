"""FulfillmentClient — error mapping unit tests.

Two cases:
  1. Server returns ``UNAVAILABLE`` → ``FulfillmentUnavailable`` raised.
     Drives the worker into the retry-with-backoff path.
  2. Server returns ``INTERNAL`` → ``FulfillmentError`` raised.
     Drives the worker into the log-and-skip path.

Both run the REAL client against a REAL ``grpc.aio.server`` from
``tests/mocks/`` — no class-level mocking. The point is exactly to
exercise the status-code-to-exception mapping in
``app/grpc/clients/fulfillment.py`` against an actual gRPC error
trailer, not a hand-crafted exception.
"""

from __future__ import annotations

from datetime import datetime, timezone

import grpc
import pytest

from app.grpc.clients.fulfillment import (
    FulfillmentClient,
    FulfillmentError,
    FulfillmentUnavailable,
    RpcContext,
)
from tests.mocks.fulfillment_core_failure import start_failure_mock


def _ctx() -> RpcContext:
    return RpcContext(
        tenant_id="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        actor_id="system:test",
        correlation_id="corr-1",
        idempotency_key="pushback:test:1",
    )


async def test_unavailable_maps_to_fulfillment_unavailable():
    port, stop, _ = await start_failure_mock(status_code=grpc.StatusCode.UNAVAILABLE)
    client = FulfillmentClient(target=f"127.0.0.1:{port}")
    await client.start()
    try:
        with pytest.raises(FulfillmentUnavailable):
            await client.record_redemption(
                redemption_token="abc",
                scanner_id="dev-1",
                event_id="11111111-1111-1111-1111-111111111111",
                scanned_at=datetime.now(timezone.utc),
                ctx=_ctx(),
            )
    finally:
        await client.close()
        await stop()


async def test_internal_maps_to_fulfillment_error():
    port, stop, _ = await start_failure_mock(status_code=grpc.StatusCode.INTERNAL)
    client = FulfillmentClient(target=f"127.0.0.1:{port}")
    await client.start()
    try:
        with pytest.raises(FulfillmentError):
            await client.record_redemption(
                redemption_token="abc",
                scanner_id="dev-1",
                event_id="11111111-1111-1111-1111-111111111111",
                scanned_at=datetime.now(timezone.utc),
                ctx=_ctx(),
            )
    finally:
        await client.close()
        await stop()


async def test_unreachable_target_maps_to_fulfillment_unavailable():
    """Closed (no server) target. The async channel surfaces this as a
    UNAVAILABLE on the first call. Catches the case where the worker
    boots before fulfillment-core is reachable.
    """
    # Bind a port and immediately stop the server so the address is
    # closed when we dial it.
    port, stop, _ = await start_failure_mock(status_code=grpc.StatusCode.UNAVAILABLE)
    await stop()

    client = FulfillmentClient(target=f"127.0.0.1:{port}")
    await client.start()
    try:
        with pytest.raises(FulfillmentUnavailable):
            await client.record_redemption(
                redemption_token="abc",
                scanner_id="dev-1",
                event_id="11111111-1111-1111-1111-111111111111",
                scanned_at=datetime.now(timezone.utc),
                ctx=_ctx(),
            )
    finally:
        await client.close()
