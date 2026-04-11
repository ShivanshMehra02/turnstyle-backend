// Mock counterparty for fulfillment-core's TenantSyncService — failure
// variant. Returns grpc.status.UNAVAILABLE for every Sync* call.

import { startMock, SyncMock } from './_grpc-engine';

export function startFulfillmentCoreMockFailure(): Promise<SyncMock> {
  return startMock('fulfillment-core', 'failure');
}
