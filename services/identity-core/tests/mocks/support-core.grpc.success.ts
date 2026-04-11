// Mock counterparty for support-core's TenantSyncService — success
// variant. Returns APPLIED for every Sync* call. See _grpc-engine.ts
// for the contract.

import { startMock, SyncMock } from './_grpc-engine';

export function startSupportCoreMockSuccess(): Promise<SyncMock> {
  return startMock('support-core', 'success');
}
