"""Async gRPC client wrapper for fulfillment-core's FulfillmentService.

Scanner-ingest only ever calls ONE method on this client:
`RecordRedemption`. The hot scan path is local-only by design, so
ValidateTicketForRedemption isn't needed here. The client is owned
by the push-back worker, constructed once at app startup and stored
on `app.state.fulfillment` so the lifespan can clean it up.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Optional

import grpc
from google.protobuf.timestamp_pb2 import Timestamp

from app.config import settings
from app.grpc.generated import (  # noqa: F401  (sys.path shim runs on import)
    common_pb2,
    fulfillment_pb2,
    fulfillment_pb2_grpc,
)


class FulfillmentError(Exception):
    """Non-recoverable error from fulfillment-core. Worker logs and skips."""


class FulfillmentUnavailable(Exception):
    """Network / UNAVAILABLE — worker leaves the row queued for retry."""


@dataclass(frozen=True)
class RpcContext:
    tenant_id: str
    actor_id: str
    correlation_id: str
    idempotency_key: str

    def to_proto(self) -> "common_pb2.RequestContext":
        return common_pb2.RequestContext(
            tenant_id=self.tenant_id,
            actor_id=self.actor_id,
            correlation_id=self.correlation_id,
            idempotency_key=self.idempotency_key,
        )


def _ts(dt: datetime) -> Timestamp:
    t = Timestamp()
    t.FromDatetime(dt)
    return t


class FulfillmentClient:
    def __init__(self, target: Optional[str] = None) -> None:
        self._target = target or settings.fulfillment_core_grpc_url
        self._channel: Optional[grpc.aio.Channel] = None
        self._stub: Optional[fulfillment_pb2_grpc.FulfillmentServiceStub] = None

    async def start(self) -> None:
        if self._channel is None:
            self._channel = grpc.aio.insecure_channel(self._target)
            self._stub = fulfillment_pb2_grpc.FulfillmentServiceStub(self._channel)

    async def close(self) -> None:
        if self._channel is not None:
            await self._channel.close()
            self._channel = None
            self._stub = None

    async def record_redemption(
        self,
        *,
        scanner_id: str,
        event_id: str,
        scanned_at: datetime,
        ctx: RpcContext,
        redemption_token: str = "",
        scan_code_hash: str = "",
    ) -> "fulfillment_pb2.RecordRedemptionResponse":
        """Push a redemption to fulfillment-core.

        Pass EITHER ``scan_code_hash`` (push-back flow — we only stored
        the hash and never the raw scan code) OR ``redemption_token``
        (plaintext flow — not used in scanner-ingest today but the proto
        field remains the canonical "caller has plaintext" path).
        """
        await self.start()
        assert self._stub is not None
        if not scan_code_hash and not redemption_token:
            raise FulfillmentError(
                "record_redemption: either scan_code_hash or redemption_token required"
            )
        req = fulfillment_pb2.RecordRedemptionRequest(
            ctx=ctx.to_proto(),
            redemption_token=redemption_token,
            scan_code_hash=scan_code_hash,
            scanner_id=scanner_id,
            event_id=event_id,
            scanned_at=_ts(scanned_at),
        )
        try:
            return await self._stub.RecordRedemption(req, timeout=2.0)
        except grpc.aio.AioRpcError as e:
            if e.code() == grpc.StatusCode.UNAVAILABLE:
                raise FulfillmentUnavailable(str(e)) from e
            raise FulfillmentError(
                f"record_redemption failed: {e.code()}: {e.details()}"
            ) from e
