"""In-process gRPC mock of fulfillment-core's FulfillmentService.

Implements the real ``fulfillment.proto`` surface (only the
``RecordRedemption`` RPC — that's the only one scanner-ingest's
push-back worker calls). Returns canned but realistic responses and
dedupes idempotency_key replays so the worker's retry path can be
exercised end-to-end.

This is a *real* gRPC server — bound to ``127.0.0.1:0`` so each test
gets a free port. Tests point the real ``FulfillmentClient`` at the
returned port; nothing is mocked at the client class layer.
"""

from __future__ import annotations

from typing import Awaitable, Callable, Tuple

import grpc
from google.protobuf.timestamp_pb2 import Timestamp

from app.grpc.generated import fulfillment_pb2, fulfillment_pb2_grpc


class _SuccessFulfillmentService(fulfillment_pb2_grpc.FulfillmentServiceServicer):
    """Idempotent happy-path implementation.

    Tracks ``idempotency_key`` so a replay returns the same response
    with ``was_already_redeemed=True``. Real fulfillment-core does the
    same dedupe via its ``idempotency_keys`` table — we mimic the
    behaviour so the wire-level contract is what's actually under test.
    """

    def __init__(self) -> None:
        self.calls: list[fulfillment_pb2.RecordRedemptionRequest] = []
        self._seen_keys: set[str] = set()

    async def RecordRedemption(  # noqa: N802 — gRPC method name
        self,
        request: fulfillment_pb2.RecordRedemptionRequest,
        context: grpc.aio.ServicerContext,
    ) -> fulfillment_pb2.RecordRedemptionResponse:
        self.calls.append(request)
        key = request.ctx.idempotency_key
        was_already = key in self._seen_keys
        self._seen_keys.add(key)

        ticket = fulfillment_pb2.Ticket(
            ticket_id=f"ticket-{request.redemption_token[:12]}",
            event_id=request.event_id,
            status=fulfillment_pb2.TICKET_REDEEMED,
            redemption_token=request.redemption_token,
            issued_at=Timestamp(),
        )
        return fulfillment_pb2.RecordRedemptionResponse(
            was_already_redeemed=was_already,
            ticket=ticket,
        )


async def start_success_mock() -> Tuple[int, Callable[[], Awaitable[None]], _SuccessFulfillmentService]:
    """Start the success mock on a free port.

    Returns ``(port, stop, service)``. ``service`` is exposed so tests
    can introspect ``calls`` and assert which keys were seen.
    """
    server = grpc.aio.server()
    service = _SuccessFulfillmentService()
    fulfillment_pb2_grpc.add_FulfillmentServiceServicer_to_server(service, server)
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()

    async def stop() -> None:
        await server.stop(grace=0.2)

    return port, stop, service
