// Mock counterparty for scanner-ingest's TenantSyncService — success
// variant. Returns APPLIED for every Sync* call.

import { startMock, SyncMock } from './_grpc-engine';

export function startScannerIngestMockSuccess(): Promise<SyncMock> {
  return startMock('scanner-ingest', 'success');
}
