// Mock counterparty for box-office's TenantSyncService — failure
// variant. Returns grpc.status.UNAVAILABLE for every Sync* call.

import { startMock, SyncMock } from './_grpc-engine';

export function startBoxOfficeMockFailure(): Promise<SyncMock> {
  return startMock('box-office', 'failure');
}
