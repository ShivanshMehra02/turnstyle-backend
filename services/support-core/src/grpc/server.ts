// Build and start the gRPC server using the **generated stubs** from
// proto:generate (grpc_tools_node_protoc output). This replaces the
// previous proto-loader approach, which is incompatible with Bun's
// node:http2 implementation.
//
// The generated *_grpc_pb.js files carry their own serialize/deserialize
// functions backed by google-protobuf's binary codec — the same path
// the reference service (reference/grpc/docker/src/index.ts) uses
// successfully under Bun.
//
// Handlers still receive/return plain camelCase objects (our types.ts
// interfaces). The `wrapGenerated()` bridge does `.toObject()` on the
// inbound protobuf message and constructs the response message class
// from the handler's plain-object return value.

import "./bun-http2-fix"; // must be first — patches http2 before grpc-js loads
import {
  Server,
  ServerCredentials,
  type ServerUnaryCall,
  type sendUnaryData,
} from "@grpc/grpc-js";
import { resolve } from "node:path";
import env from "../config/env";
import { logger } from "../lib/logging/logger";
import { wrap, type WrappedHandler } from "./interceptors/wrap";
import {
  addComment,
  assignTicket,
  fileTicket,
  getTicket,
  listTicketEvents,
  listTickets,
  updateTicketStatus,
} from "./service/support-service";
import {
  syncBuyer,
  syncMembership,
  syncTenant,
  syncTicket,
  syncUser,
} from "./service/tenant-sync-service";

// Generated service definitions (carry serialize/deserialize).
// @ts-ignore — CommonJS generated code, no TS module declaration
import { SupportServiceService } from "./generated/server/support_grpc_pb";
// @ts-ignore
import { TenantSyncServiceService } from "./generated/server/sync_grpc_pb";

// ---------------------------------------------------------------------------
// Bridge: convert between google-protobuf message classes (what the
// generated service definition expects on the wire) and the plain
// camelCase objects our handler functions consume/produce.
//
// `.toObject()` on a protobuf Message gives us the camelCase plain
// object matching our types.ts interfaces. For the response direction
// we rely on the fact that @grpc/grpc-js passes the handler's return
// through the service definition's `responseSerialize` — which expects
// a protobuf Message instance. We can't just return a plain object.
//
// The simplest approach: build a new Message instance and populate it
// from the plain object using `Message.deserializeBinary(
// Message.serializeBinary(msg))` — but that's circular. Instead we
// pass the plain response object through the generated pb class's
// constructor-like pattern. google-protobuf messages support
// construction from an array of field values, but the mapping is
// fragile. The safest path: return the plain object and override the
// service definition's serialize to use a JSON-based roundtrip.
//
// Actually, the cleanest approach (matching the reference) is to have
// handlers work directly with protobuf message classes. But that would
// require rewriting every handler. So we take a middle path: we swap
// the service definition's serialize/deserialize to use JSON codec
// which @grpc/grpc-js supports — the service definition is just a
// plain object we can patch.
// ---------------------------------------------------------------------------

/**
 * Clone a service definition, replacing serialize/deserialize with
 * JSON-based functions so handlers can receive/return plain objects
 * instead of google-protobuf Message instances.
 */
function jsonifyServiceDef(serviceDef: any): any {
  const patched: any = {};
  for (const [methodName, methodDef] of Object.entries<any>(serviceDef)) {
    patched[methodName] = {
      ...methodDef,
      requestDeserialize: (buf: Buffer) => {
        // Use the original deserialize to get a Message, then .toObject()
        const msg = methodDef.requestDeserialize(buf);
        return msg.toObject();
      },
      // Response: handler returns a plain object. We need to serialize it.
      // Build a Message from the plain object using the pb class's
      // fromObject or manual setters. The simplest universal approach:
      // use the original responseSerialize but feed it a Message built
      // from the plain object.
      //
      // google-protobuf doesn't have a universal `fromObject()`. But
      // the generated _pb.js files DO have `deserializeBinary` which
      // takes bytes. We can serialize the plain object to bytes via
      // jspb.Message if we know the class. Instead, let's keep the
      // original serialize and require handlers to return Message
      // instances — OR we use a different strategy.
      //
      // Strategy: we keep the handler returning plain objects BUT we
      // wrap each handler to construct the response Message manually.
      // This is per-method, so we do it in the wrap() adapter below.
    };
  }
  return patched;
}

// Actually, the cleanest solution: wrap each handler so it receives
// `.toObject()` from the request and must return a plain object, then
// the wrapper constructs the response protobuf Message using the pb
// class. We need the pb class for each response type.

// Import the pb message classes for response construction
// @ts-ignore
import * as support_pb from "./generated/server/support_pb";
// @ts-ignore
import * as sync_pb from "./generated/server/sync_pb";
// @ts-ignore
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb";

/**
 * Create a grpc handleUnaryCall that:
 *  1. Calls `.toObject()` on the inbound protobuf Message → plain object
 *  2. Passes it through our existing wrap() + handler pipeline
 *  3. Takes the plain-object response and builds a protobuf Message
 *
 * `ResponseClass` is the generated _pb class (e.g. `support_pb.FileTicketResponse`).
 * It has a constructor + setXxx methods. We use a generic `fromPlainObject`
 * helper that walks the plain object keys and calls `setXxx`.
 */
/**
 * Find a nested protobuf Message class from the pb module by field name.
 * Convention: field "ack" → look for a class whose name ends with "Ack"
 * (e.g. SyncAck) and has a serializeBinary prototype method.
 */
function findNestedClass(pbModule: any, fieldPascal: string): any | null {
  if (!pbModule) return null;
  for (const [name, cls] of Object.entries(pbModule)) {
    if (
      name.endsWith(fieldPascal) &&
      typeof cls === "function" &&
      typeof (cls as any).prototype?.serializeBinary === "function"
    ) {
      return cls;
    }
  }
  return null;
}

function fromPlainObject<T>(ResponseClass: any, plain: any, pbModule?: any): T {
  const msg = new ResponseClass();
  if (!plain) return msg;

  for (const [key, value] of Object.entries(plain)) {
    if (value === undefined || value === null) continue;
    const pascal = key.charAt(0).toUpperCase() + key.slice(1);
    const setter = `set${pascal}`;
    if (typeof (msg as any)[setter] !== "function") continue;

    // --- ISO timestamp string → google.protobuf.Timestamp ---
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
      const ms = new Date(value).getTime();
      if (!isNaN(ms)) {
        const ts = new Timestamp();
        ts.setSeconds(Math.floor(ms / 1000));
        ts.setNanos((ms % 1000) * 1e6);
        (msg as any)[setter](ts);
        continue;
      }
    }

    // --- nested message (object, not array) ---
    if (typeof value === "object" && !Array.isArray(value)) {
      const getter = `get${pascal}`;
      const existing = (msg as any)[getter]?.();
      let NestedClass: any = null;

      if (existing && typeof existing.serializeBinary === "function") {
        NestedClass = existing.constructor;
      } else {
        NestedClass = findNestedClass(pbModule, pascal);
      }

      if (NestedClass) {
        const nested = fromPlainObject(NestedClass, value, pbModule);
        (msg as any)[setter](nested);
        continue;
      }
    }

    // --- repeated field ---
    if (Array.isArray(value)) {
      const listSetter = `set${pascal}List`;
      if (typeof (msg as any)[listSetter] === "function") {
        // If elements are plain objects that map to a proto Message,
        // convert each one.
        const NestedClass = findNestedClass(pbModule, pascal.replace(/List$/, "").replace(/s$/, ""));
        if (NestedClass && value.length > 0 && typeof value[0] === "object") {
          const items = value.map((v: any) => fromPlainObject(NestedClass, v, pbModule));
          (msg as any)[listSetter](items);
        } else {
          (msg as any)[listSetter](value);
        }
        continue;
      }
    }

    // --- enum string→number ---
    if (typeof value === "string") {
      // Try the response class first (nested enums), then fall back to
      // the pb module's top-level enum maps (e.g. support_pb.TicketCategory).
      let resolved = false;
      for (const source of [ResponseClass, pbModule]) {
        if (!source) continue;
        // Check both exact pascal match and common proto naming patterns:
        // field "category" → TicketCategory, field "status" → TicketStatus, etc.
        for (const [enumName, enumMap] of Object.entries(source)) {
          if (
            typeof enumMap === "object" &&
            enumMap !== null &&
            !Array.isArray(enumMap) &&
            enumName.endsWith(pascal)
          ) {
            const enumKey = value.toUpperCase();
            if (enumKey in (enumMap as Record<string, unknown>)) {
              (msg as any)[setter]((enumMap as Record<string, number>)[enumKey]);
              resolved = true;
              break;
            }
          }
        }
        if (resolved) break;
      }
      if (resolved) continue;
    }

    (msg as any)[setter](value);
  }
  return msg as T;
}

type WrapOpts = Parameters<typeof wrap>[1];

function bridgeHandler<Req, Res>(
  handler: WrappedHandler<any, any>,
  ResponseClass: any,
  opts?: WrapOpts,
  pbModule?: any,
) {
  const wrapped = wrap(handler, opts);
  return async (call: ServerUnaryCall<Req, Res>, callback: sendUnaryData<Res>) => {
    // Convert inbound protobuf Message to plain object
    const plainReq = (call.request as any).toObject();
    // Create a fake call with the plain request so wrap() sees it
    const fakeCall = Object.create(call);
    fakeCall.request = plainReq;

    const fakeCallback: sendUnaryData<any> = (err, plainRes, trailer, flags) => {
      if (err) {
        callback(err, null as any, trailer, flags);
        return;
      }
      // Convert plain response object to protobuf Message
      const msg = fromPlainObject<Res>(ResponseClass, plainRes, pbModule);
      callback(null, msg, trailer, flags);
    };

    await wrapped(fakeCall, fakeCallback);
  };
}

export function buildGrpcServer(): Server {
  const server = new Server();

  server.addService(SupportServiceService, {
    fileTicket: bridgeHandler(fileTicket, support_pb.FileTicketResponse, undefined, support_pb),
    getTicket: bridgeHandler(getTicket, support_pb.GetTicketResponse, { requireIdempotencyKey: false }, support_pb),
    updateTicketStatus: bridgeHandler(updateTicketStatus, support_pb.UpdateTicketStatusResponse, undefined, support_pb),
    assignTicket: bridgeHandler(assignTicket, support_pb.AssignTicketResponse, undefined, support_pb),
    addComment: bridgeHandler(addComment, support_pb.AddCommentResponse, undefined, support_pb),
    listTickets: bridgeHandler(listTickets, support_pb.ListTicketsResponse, { requireIdempotencyKey: false }, support_pb),
    listTicketEvents: bridgeHandler(listTicketEvents, support_pb.ListTicketEventsResponse, { requireIdempotencyKey: false }, support_pb),
  });

  server.addService(TenantSyncServiceService, {
    syncTenant: bridgeHandler(syncTenant, sync_pb.SyncTenantResponse, { allowEmptyTenantId: true }, sync_pb),
    syncUser: bridgeHandler(syncUser, sync_pb.SyncUserResponse, { allowEmptyTenantId: true }, sync_pb),
    syncMembership: bridgeHandler(syncMembership, sync_pb.SyncMembershipResponse, { allowEmptyTenantId: true }, sync_pb),
    syncBuyer: bridgeHandler(syncBuyer, sync_pb.SyncBuyerResponse, { allowEmptyTenantId: true }, sync_pb),
    syncTicket: bridgeHandler(syncTicket, sync_pb.SyncTicketResponse, { allowEmptyTenantId: true }, sync_pb),
  });

  // Note: ReflectionService is dropped for now. It required the proto-loader
  // PackageDefinition. We can re-add it later using the generated stubs if
  // needed. The gRPC server itself works without it.

  return server;
}

export async function startGrpcServer(server: Server): Promise<void> {
  await new Promise<void>((res, rej) => {
    server.bindAsync(
      `0.0.0.0:${env.GRPC_PORT}`,
      ServerCredentials.createInsecure(),
      (err) => (err ? rej(err) : res()),
    );
  });
  logger.info({ port: env.GRPC_PORT }, "grpc server listening");
}

export function stopGrpcServer(server: Server): Promise<void> {
  return new Promise((res) => server.tryShutdown(() => res()));
}
