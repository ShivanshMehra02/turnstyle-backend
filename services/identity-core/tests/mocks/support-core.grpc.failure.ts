// Mock counterparty for support-core's TenantSyncService — failure
// variant. Returns grpc.status.UNAVAILABLE for every Sync* call.

import { startMock, SyncMock } from './_grpc-engine';

export function startSupportCoreMockFailure(): Promise<SyncMock> {
  return startMock('support-core', 'failure');
}
