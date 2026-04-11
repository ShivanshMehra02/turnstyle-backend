// Mock counterparty for box-office's TenantSyncService — success
// variant. Returns APPLIED for every Sync* call.

import { startMock, SyncMock } from './_grpc-engine';

export function startBoxOfficeMockSuccess(): Promise<SyncMock> {
  return startMock('box-office', 'success');
}
