// Dynamic proto loading via @grpc/proto-loader. We deliberately skip
// ts-proto codegen — keeping the proto layer dynamic means there's a
// single source of truth (the .proto files under proto/) and no
// generated tree to keep in sync. The trade-off is that handlers see
// untyped `any` payloads; the gRPC service modules layer thin TS types
// on top.

import path from "path";
import * as protoLoader from "@grpc/proto-loader";
import * as grpc from "@grpc/grpc-js";

// Proto files live alongside the compiled output as `dist/proto/...` after
// `npm run build` (or as `src/../proto` when running ts-jest from source).
// Try the dist sibling first (covers `node dist/index.js`), fall back to the
// repo-root sibling (covers ts-jest invoking the .ts source directly).
import fs from "fs";
const distSibling = path.resolve(__dirname, "../proto");
const sourceSibling = path.resolve(__dirname, "../../proto");
const PROTO_ROOT = fs.existsSync(distSibling) ? distSibling : sourceSibling;

const loaderOptions: protoLoader.Options = {
  // Keep snake_case field names: every handler in src/grpc/service/*
  // reads `ctx.tenant_id`, `req.order_id`, `req.hold_ids`, etc, and the
  // `was_already_*` reply booleans are also snake_case. Flipping this
  // to false would force every handler + test to use the lowerCamelCase
  // mapping, which the rest of the codebase doesn't.
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
  includeDirs: [
    path.join(PROTO_ROOT, "common"),
    path.join(PROTO_ROOT, "server"),
    path.join(PROTO_ROOT, "client"),
  ],
};

function loadDef(file: string): protoLoader.PackageDefinition {
  return protoLoader.loadSync(file, loaderOptions);
}

function load(file: string): grpc.GrpcObject {
  return grpc.loadPackageDefinition(loadDef(file));
}

// Combined package definition for the server-side surface — used by the
// reflection service so `grpcurl -plaintext localhost:50054 list` works.
export const serverReflectionDef: protoLoader.PackageDefinition = {
  ...loadDef(path.join(PROTO_ROOT, "server/fulfillment.proto")),
  ...loadDef(path.join(PROTO_ROOT, "server/sync.proto")),
};

export const fulfillmentProto = load(
  path.join(PROTO_ROOT, "server/fulfillment.proto")
);
export const syncProto = load(path.join(PROTO_ROOT, "server/sync.proto"));
export const supportProto = load(
  path.join(PROTO_ROOT, "client/support.proto")
);

// Convenience accessors. The package path comes from the `package`
// declaration in each .proto file.
export const FulfillmentService =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (fulfillmentProto as any).turnstyle.fulfillment.v1.FulfillmentService;
export const TenantSyncService =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (syncProto as any).turnstyle.sync.v1.TenantSyncService;
export const SupportServiceClient =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supportProto as any).turnstyle.support.v1.SupportService;
