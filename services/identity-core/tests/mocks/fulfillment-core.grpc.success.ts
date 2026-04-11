// Mock counterparty for fulfillment-core's TenantSyncService — success
// variant. Returns APPLIED for every Sync* call.

import { startMock, SyncMock } from './_grpc-engine';

export function startFulfillmentCoreMockSuccess(): Promise<SyncMock> {
  return startMock('fulfillment-core', 'success');
}
