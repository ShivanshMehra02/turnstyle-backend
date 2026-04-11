"""Mock counterparties for cross-service tests.

The post-bootstrap test pattern is "no class-level mocks" — every
cross-service call must travel through the real client against an
in-process server that happens to be canned. These mocks live here:

* ``fulfillment_core_success`` / ``fulfillment_core_failure`` — real
  ``grpc.aio.server`` instances implementing the fulfillment.proto
  service. Bind to ``127.0.0.1:0`` so each test gets a free port.
  ``start_mock(kind)`` returns ``(port, stop, service)``.

* ``identity_core_sync_success`` — a tiny client helper that posts
  SyncTenant / SyncUser / SyncMembership / SyncBuyer requests against
  scanner-ingest's real ``TenantSyncService`` server. Lets the
  receiver tests exercise the real handlers without booting
  identity-core.

* ``box_office_sync_success`` — same shape, but for ``SyncTicket``
  (which fulfillment-core, not box-office, actually pushes — the
  per-service prompt names this file by the dependency direction not
  the source service. The misnomer is documented inside the file).
"""

from .box_office_sync_success import push_ticket
from .fulfillment_core_failure import start_failure_mock
from .fulfillment_core_success import start_success_mock
from .identity_core_sync_success import (
    push_buyer,
    push_membership,
    push_tenant,
    push_user,
)

__all__ = [
    "start_success_mock",
    "start_failure_mock",
    "start_mock",
    "push_tenant",
    "push_user",
    "push_membership",
    "push_buyer",
    "push_ticket",
]


async def start_mock(kind: str):
    """Convenience dispatcher used by integration tests.

    ``kind`` is one of ``"success"`` | ``"failure"``. Returns
    ``(port, stop, service)`` where ``stop`` is an async callable.
    """
    if kind == "success":
        return await start_success_mock()
    if kind == "failure":
        return await start_failure_mock()
    raise ValueError(f"unknown mock kind: {kind!r}")
