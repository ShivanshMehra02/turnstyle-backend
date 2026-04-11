// Dynamic proto loader. We use @grpc/proto-loader rather than ts-proto
// codegen because:
//   1. ts-proto requires `protoc` on the host (or @bufbuild plugins).
//      proto-loader is pure JS and ships in our deps already.
//   2. The contracts are stable enough that we don't need compile-time
//      type checking on every wire field — the orchestrator wraps every
//      RPC in a thin typed adapter (see clients/) anyway.
//
// If a future round demands tighter typing, swap this for ts-proto and
// keep the same client wrappers — the surface area below is what
// matters.

import { loadSync, type Options } from "@grpc/proto-loader";
import * as grpc from "@grpc/grpc-js";
import { join } from "node:path";

const PROTO_DIR = join(import.meta.dir, "../../../proto");

const COMMON: Options = {
  // keepCase: true so the JS API uses the .proto file's snake_case field
  // names verbatim. Every caller in this service (clients/, services/,
  // orchestrator, tests) writes and reads fields as snake_case; flipping
  // this to false silently drops every field because proto-loader looks
  // up descriptors by the configured casing.
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
  includeDirs: [
    join(PROTO_DIR, "common"),
    join(PROTO_DIR, "client"),
    join(PROTO_DIR, "server"),
  ],
};

export function loadProto(relativePath: string): grpc.GrpcObject {
  const def = loadSync(join(PROTO_DIR, relativePath), COMMON);
  return grpc.loadPackageDefinition(def);
}

// Cached package roots used across the codebase.
export const fulfillmentPkg = loadProto("client/fulfillment.proto");
export const supportPkg = loadProto("client/support.proto");
export const syncPkg = loadProto("server/sync.proto");

// Walk a loaded grpc object to find a service constructor by fully
// qualified name (e.g. "turnstyle.fulfillment.v1.FulfillmentService").
// Returns the constructor (which doubles as a Client class and a
// service definition).
export function getService(pkg: grpc.GrpcObject, fqn: string): any {
  return fqn.split(".").reduce<any>((acc, part) => acc?.[part], pkg);
}
