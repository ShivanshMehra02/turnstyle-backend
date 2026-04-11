// Minimal in-process gRPC server implementing TenantSyncService. Used by
// integration tests to stand in for the four real downstream receivers.
//
// Configurable via `behavior` to fail N times before returning APPLIED,
// always fail with a status code, or unconditionally succeed. Tracks
// every request it receives so tests can assert on call shape.

import * as grpc from '@grpc/grpc-js';
import { getSyncServiceClient } from '@/grpc/proto-loader';
import * as path from 'path';
import * as protoLoader from '@grpc/proto-loader';

export type FakeBehavior =
  | { kind: 'always-ok' }
  | { kind: 'fail-n-then-ok'; n: number }
  | { kind: 'always-fail' };

export interface RecordedCall {
  method: 'SyncTenant' | 'SyncUser' | 'SyncMembership' | 'SyncBuyer';
  request: any;
}

export interface FakeReceiver {
  port: number;
  url: string;
  calls: RecordedCall[];
  setBehavior(b: FakeBehavior): void;
  shutdown(): Promise<void>;
}

function loadServiceDef(): grpc.ServiceDefinition {
  const PROTO_ROOT = path.resolve(__dirname, '../../proto');
  const def = protoLoader.loadSync(path.join(PROTO_ROOT, 'client/sync.proto'), {
    keepCase: true,
    longs: Number,
    enums: String,
    defaults: true,
    oneofs: true,
    includeDirs: [path.join(PROTO_ROOT, 'common'), path.join(PROTO_ROOT, 'client')],
  });
  const root: any = grpc.loadPackageDefinition(def);
  return root.turnstyle.sync.v1.TenantSyncService.service;
}

export async function startFakeReceiver(
  initial: FakeBehavior = { kind: 'always-ok' },
): Promise<FakeReceiver> {
  let behavior = initial;
  let failuresSoFar = 0;
  const calls: RecordedCall[] = [];

  const handler =
    (method: RecordedCall['method']) =>
    (call: grpc.ServerUnaryCall<any, any>, cb: grpc.sendUnaryData<any>) => {
      calls.push({ method, request: call.request });
      if (behavior.kind === 'always-fail') {
        return cb({ code: grpc.status.UNAVAILABLE, details: 'fake-fail' } as grpc.ServiceError);
      }
      if (behavior.kind === 'fail-n-then-ok' && failuresSoFar < behavior.n) {
        failuresSoFar++;
        return cb({ code: grpc.status.UNAVAILABLE, details: 'fake-fail' } as grpc.ServiceError);
      }
      const localVersion = Number(call.request?.tenant?.version ?? call.request?.membership?.version ?? call.request?.buyer?.version ?? 0);
      cb(null, { ack: { outcome: 'APPLIED', local_version: localVersion } });
    };

  const server = new grpc.Server();
  server.addService(loadServiceDef(), {
    SyncTenant: handler('SyncTenant'),
    SyncUser: handler('SyncUser'),
    SyncMembership: handler('SyncMembership'),
    SyncBuyer: handler('SyncBuyer'),
  });

  const port: number = await new Promise((resolve, reject) => {
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, p) => {
      if (err) return reject(err);
      resolve(p);
    });
  });

  // Touch the proto loader so it caches the same definition the prod
  // client uses (and to ensure proto loading isn't broken).
  getSyncServiceClient();

  return {
    port,
    url: `127.0.0.1:${port}`,
    calls,
    setBehavior(b) {
      behavior = b;
      failuresSoFar = 0;
    },
    async shutdown() {
      await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
    },
  };
}
