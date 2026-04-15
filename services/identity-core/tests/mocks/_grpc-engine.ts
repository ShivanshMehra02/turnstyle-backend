// Internal engine that backs every per-service gRPC mock under
// tests/mocks/. The four downstreams (support-core, box-office,
// fulfillment-core, scanner-ingest) all implement the SAME proto
// (proto/client/sync.proto → TenantSyncService) so a single in-process
// fake server is enough — the per-service files exist purely so test
// imports document intent (`box-office.grpc.success.ts` reads better
// than `_grpc-engine.ts startMock('box-office', 'success')`).
//
// Behavior contract:
//   - 'success' → APPLIED for every method, on every call.
//   - 'failure' → grpc.status.UNAVAILABLE for every method, on every
//     call. NOT NOOP_STALE — that's a receiver-side stale-version
//     no-op signal, which is success-shaped, not a transport error.
//
// Each mock instance:
//   - binds to a free port on 127.0.0.1
//   - rewrites the matching env var (`SUPPORT_CORE_GRPC_URL` etc.)
//     so the production sync.client picks it up the next time it
//     resolves
//   - records every inbound request for assertion
//   - exposes setBehavior() so a test can flip success ↔ failure
//     mid-test (used by the recovery scenarios)
//
// `stop()` MUST be called from afterEach/afterAll. Forgetting it leaks
// the bound socket for the rest of the suite.

import { startFakeReceiver, FakeReceiver, FakeBehavior } from '../helpers/fake-sync-receiver';

export type MockKind = 'success' | 'failure';
export type MockServiceName =
  | 'support-core'
  | 'box-office'
  | 'fulfillment-core'
  | 'scanner-ingest';

const ENV_VAR_FOR: Record<MockServiceName, string> = {
  'support-core': 'SUPPORT_CORE_GRPC_URL',
  'box-office': 'BOX_OFFICE_GRPC_URL',
  'fulfillment-core': 'FULFILLMENT_CORE_GRPC_URL',
  'scanner-ingest': 'SCANNER_INGEST_GRPC_URL',
};

function behaviorOf(kind: MockKind): FakeBehavior {
  return kind === 'success' ? { kind: 'always-ok' } : { kind: 'always-fail' };
}

export interface SyncMock {
  port: number;
  url: string;
  /** Every inbound request, in order. */
  calls: FakeReceiver['calls'];
  /** Flip behavior at runtime — used by recovery tests. */
  setBehavior(kind: MockKind): void;
  /** Test knob for VenueQueryService.IsSectionInUse; defaults to false. */
  setSectionInUse(inUse: boolean): void;
  /** MUST be called from afterEach. */
  stop(): Promise<void>;
}

export async function startMock(
  service: MockServiceName,
  kind: MockKind,
): Promise<SyncMock> {
  const fake = await startFakeReceiver(behaviorOf(kind));
  const envVar = ENV_VAR_FOR[service];
  const previous = process.env[envVar];
  process.env[envVar] = fake.url;

  return {
    port: fake.port,
    url: fake.url,
    calls: fake.calls,
    setBehavior(next: MockKind) {
      fake.setBehavior(behaviorOf(next));
    },
    setSectionInUse(inUse: boolean) {
      fake.setSectionInUse(inUse);
    },
    async stop() {
      await fake.shutdown();
      if (previous === undefined) delete process.env[envVar];
      else process.env[envVar] = previous;
    },
  };
}
