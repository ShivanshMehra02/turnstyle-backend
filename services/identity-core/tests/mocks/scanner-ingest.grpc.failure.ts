// Mock counterparty for scanner-ingest's TenantSyncService — failure
// variant. Returns grpc.status.UNAVAILABLE for every Sync* call.

import { startMock, SyncMock } from './_grpc-engine';

export function startScannerIngestMockFailure(): Promise<SyncMock> {
  return startMock('scanner-ingest', 'failure');
}
