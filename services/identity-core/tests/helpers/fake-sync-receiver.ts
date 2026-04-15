// Minimal in-process gRPC server implementing TenantSyncService (and,
// for the box-office variant, VenueQueryService). Used by integration
// tests to stand in for the four real downstream receivers.
//
// Configurable via `behavior` to fail N times before returning APPLIED,
// always fail with a status code, or unconditionally succeed. Tracks
// every request it receives so tests can assert on call shape.
//
// Only box-office serves VenueQueryService in production, but for test
// simplicity every fake exposes both — tests that don't exercise the
// venue-query path simply never hit it.

import * as grpc from '@grpc/grpc-js';
import { getSyncServiceClient } from '@/grpc/proto-loader';
import * as path from 'path';
import * as protoLoader from '@grpc/proto-loader';

export type FakeBehavior =
  | { kind: 'always-ok' }
  | { kind: 'fail-n-then-ok'; n: number }
  | { kind: 'always-fail' };

export interface RecordedCall {
  method:
    | 'SyncTenant'
    | 'SyncUser'
    | 'SyncMembership'
    | 'SyncBuyer'
    | 'IsSectionInUse';
  request: any;
}

export interface FakeReceiver {
  port: number;
  url: string;
  calls: RecordedCall[];
  setBehavior(b: FakeBehavior): void;
  /** Test knob: what IsSectionInUse should return. Defaults to false. */
  setSectionInUse(inUse: boolean): void;
  shutdown(): Promise<void>;
}

const PROTO_ROOT = path.resolve(__dirname, '../../proto');
const LOADER_OPTS = {
  keepCase: true,
  longs: Number,
  enums: String,
  defaults: true,
  oneofs: true,
  includeDirs: [path.join(PROTO_ROOT, 'common'), path.join(PROTO_ROOT, 'client')],
};

function loadServiceDef(): grpc.ServiceDefinition {
  const def = protoLoader.loadSync(path.join(PROTO_ROOT, 'client/sync.proto'), LOADER_OPTS);
  const root: any = grpc.loadPackageDefinition(def);
  return root.turnstyle.sync.v1.TenantSyncService.service;
}

function loadVenueQueryServiceDef(): grpc.ServiceDefinition {
  const def = protoLoader.loadSync(path.join(PROTO_ROOT, 'client/venue_query.proto'), LOADER_OPTS);
  const root: any = grpc.loadPackageDefinition(def);
  return root.turnstyle.venue_query.v1.VenueQueryService.service;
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

  let sectionInUse = false;

  const venueQueryHandler = (
    call: grpc.ServerUnaryCall<any, any>,
    cb: grpc.sendUnaryData<any>,
  ) => {
    calls.push({ method: 'IsSectionInUse', request: call.request });
    if (behavior.kind === 'always-fail') {
      return cb({ code: grpc.status.UNAVAILABLE, details: 'fake-fail' } as grpc.ServiceError);
    }
    if (behavior.kind === 'fail-n-then-ok' && failuresSoFar < behavior.n) {
      failuresSoFar++;
      return cb({ code: grpc.status.UNAVAILABLE, details: 'fake-fail' } as grpc.ServiceError);
    }
    cb(null, { in_use: sectionInUse });
  };

  const server = new grpc.Server();
  server.addService(loadServiceDef(), {
    SyncTenant: handler('SyncTenant'),
    SyncUser: handler('SyncUser'),
    SyncMembership: handler('SyncMembership'),
    SyncBuyer: handler('SyncBuyer'),
  });
  server.addService(loadVenueQueryServiceDef(), {
    IsSectionInUse: venueQueryHandler,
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
    setSectionInUse(inUse: boolean) {
      sectionInUse = inUse;
    },
    async shutdown() {
      await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
    },
  };
}
