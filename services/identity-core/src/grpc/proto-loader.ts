// Centralized proto loading. We use @grpc/proto-loader rather than ts-proto
// codegen to keep the build pipeline simple — there's no separate codegen
// step, just runtime loading of the .proto files in proto/.
//
// proto/server/identity.proto defines the IdentityService we serve.
// proto/client/sync.proto defines the TenantSyncService we call.
// proto/common/common.proto is shared by both.

import * as path from 'path';
import * as protoLoader from '@grpc/proto-loader';
import * as grpc from '@grpc/grpc-js';

const PROTO_ROOT = path.resolve(__dirname, '../../proto');
const COMMON_DIR = path.join(PROTO_ROOT, 'common');

const loaderOpts: protoLoader.Options = {
  keepCase: true,
  longs: Number,
  enums: String,
  defaults: true,
  oneofs: true,
  includeDirs: [COMMON_DIR, path.join(PROTO_ROOT, 'server'), path.join(PROTO_ROOT, 'client')],
};

let _identity: grpc.GrpcObject | null = null;
let _sync: grpc.GrpcObject | null = null;
let _support: grpc.GrpcObject | null = null;
let _venueQuery: grpc.GrpcObject | null = null;

export function loadIdentityProto(): grpc.GrpcObject {
  if (_identity) return _identity;
  const def = protoLoader.loadSync(path.join(PROTO_ROOT, 'server/identity.proto'), loaderOpts);
  _identity = grpc.loadPackageDefinition(def);
  return _identity;
}

export function loadSyncProto(): grpc.GrpcObject {
  if (_sync) return _sync;
  const def = protoLoader.loadSync(path.join(PROTO_ROOT, 'client/sync.proto'), loaderOpts);
  _sync = grpc.loadPackageDefinition(def);
  return _sync;
}

export function getIdentityService(): grpc.ServiceClientConstructor {
  const root = loadIdentityProto() as any;
  return root.turnstyle.identity.v1.IdentityService as grpc.ServiceClientConstructor;
}

export function getSyncServiceClient(): grpc.ServiceClientConstructor {
  const root = loadSyncProto() as any;
  return root.turnstyle.sync.v1.TenantSyncService as grpc.ServiceClientConstructor;
}

export function loadSupportProto(): grpc.GrpcObject {
  if (_support) return _support;
  const def = protoLoader.loadSync(path.join(PROTO_ROOT, 'client/support.proto'), loaderOpts);
  _support = grpc.loadPackageDefinition(def);
  return _support;
}

export function getSupportServiceClient(): grpc.ServiceClientConstructor {
  const root = loadSupportProto() as any;
  return root.turnstyle.support.v1.SupportService as grpc.ServiceClientConstructor;
}

export function loadVenueQueryProto(): grpc.GrpcObject {
  if (_venueQuery) return _venueQuery;
  const def = protoLoader.loadSync(path.join(PROTO_ROOT, 'client/venue_query.proto'), loaderOpts);
  _venueQuery = grpc.loadPackageDefinition(def);
  return _venueQuery;
}

export function getVenueQueryServiceClient(): grpc.ServiceClientConstructor {
  const root = loadVenueQueryProto() as any;
  return root.turnstyle.venue_query.v1.VenueQueryService as grpc.ServiceClientConstructor;
}
