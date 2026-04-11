"""In-process gRPC mock of fulfillment-core that returns the error
shape scanner-ingest's worker is supposed to handle.

Default behaviour: every ``RecordRedemption`` call returns
``UNAVAILABLE`` so the worker drops into its retry-with-backoff path.
Tests that want a different status code can pass ``status_code`` to
``start_failure_mock``.

Same wire-level rules as the success mock — real ``grpc.aio.server``,
real proto. The whole point is that the FulfillmentClient's status-
code-to-exception mapping is exercised against an actual error from
an actual server.
"""

from __future__ import annotations

from typing import Awaitable, Callable, Tuple

import grpc

from app.grpc.generated import fulfillment_pb2_grpc


class _FailureFulfillmentService(fulfillment_pb2_grpc.FulfillmentServiceServicer):
    def __init__(self, status_code: grpc.StatusCode = grpc.StatusCode.UNAVAILABLE) -> None:
        self.calls: list = []
        self._status_code = status_code

    async def RecordRedemption(  # noqa: N802 — gRPC method name
        self,
        request,
        context: grpc.aio.ServicerContext,
    ):
        self.calls.append(request)
        await context.abort(self._status_code, f"mock failure: {self._status_code.name}")
        # unreachable; abort raises


async def start_failure_mock(
    status_code: grpc.StatusCode = grpc.StatusCode.UNAVAILABLE,
) -> Tuple[int, Callable[[], Awaitable[None]], _FailureFulfillmentService]:
    """Start the failure mock on a free port.

    Returns ``(port, stop, service)``.
    """
    server = grpc.aio.server()
    service = _FailureFulfillmentService(status_code=status_code)
    fulfillment_pb2_grpc.add_FulfillmentServiceServicer_to_server(service, server)
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()

    async def stop() -> None:
        await server.stop(grace=0.2)

    return port, stop, service
