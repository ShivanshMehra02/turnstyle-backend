// Wire-level failure mock for support-core's gRPC surface.
//
// Same shape as `support-core.grpc.success.ts` but every RPC returns
// `status.UNAVAILABLE`. Identity-core's tests use this to drive its
// reconciler / retry logic into the failure branch without having to
// stub the gRPC client class — they get a real `@grpc/grpc-js` Server
// returning real `ServiceError`s, so the client-side error mapping is
// exercised end-to-end.
//
// IMPORTANT: this file MUST NOT import anything from
// `services/support-core/src/`. The proto files are the only shared
// surface (rule 5: protos are sacred).
import {
  Server,
  ServerCredentials,
  type ServerUnaryCall,
  type ServiceDefinition,
  type UntypedServiceImplementation,
  type sendUnaryData,
  loadPackageDefinition,
  Metadata,
  status as Status,
} from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { resolve } from "node:path";

const PROTO_DIR = resolve(import.meta.dir, "../../proto");

interface PkgRoot {
  turnstyle: {
    support: { v1: { SupportService: { service: ServiceDefinition } } };
    sync: { v1: { TenantSyncService: { service: ServiceDefinition } } };
  };
}

function loadProtos(): PkgRoot {
  return loadPackageDefinition(
    loadSync(
      [
        `${PROTO_DIR}/server/support.proto`,
        `${PROTO_DIR}/server/sync.proto`,
      ],
      {
        keepCase: false,
        longs: Number,
        enums: String,
        defaults: true,
        oneofs: true,
        includeDirs: [`${PROTO_DIR}/server`, `${PROTO_DIR}/common`],
      },
    ),
  ) as unknown as PkgRoot;
}

interface MockHandle {
  port: number;
  stop(): Promise<void>;
}

// All RPCs in support.proto and sync.proto are unary; this alias gives
// the failure handlers a single conforming signature.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Unary = (call: ServerUnaryCall<any, any>, callback: sendUnaryData<any>) => void;

// Build a ServiceError with UNAVAILABLE + a minimal trailer so client-side
// error mapping has something realistic to read. The metadata key matches
// the convention support-core uses on the success path
// (`x-turnstyle-error-bin`) — close enough that downstream parsers exercise
// their failure branch.
function unavailable(message: string) {
  const meta = new Metadata();
  meta.set("x-turnstyle-error-code", "UNAVAILABLE");
  return Object.assign(new Error(message), {
    name: "ServiceError",
    code: Status.UNAVAILABLE,
    details: message,
    metadata: meta,
  });
}

export async function startFailureMock(): Promise<MockHandle> {
  const pkg = loadProtos();
  const server = new Server();

  const fail =
    (msg: string): Unary =>
    (_call, callback) => {
      callback(unavailable(msg));
    };

  const supportImpl: Record<string, Unary> = {
    fileTicket: fail("support-core unavailable: fileTicket"),
    getTicket: fail("support-core unavailable: getTicket"),
    updateTicketStatus: fail("support-core unavailable: updateTicketStatus"),
    assignTicket: fail("support-core unavailable: assignTicket"),
    addComment: fail("support-core unavailable: addComment"),
    listTickets: fail("support-core unavailable: listTickets"),
    listTicketEvents: fail("support-core unavailable: listTicketEvents"),
  };
  server.addService(
    pkg.turnstyle.support.v1.SupportService.service,
    supportImpl as unknown as UntypedServiceImplementation,
  );

  const syncImpl: Record<string, Unary> = {
    syncTenant: fail("support-core unavailable: syncTenant"),
    syncUser: fail("support-core unavailable: syncUser"),
    syncMembership: fail("support-core unavailable: syncMembership"),
    syncBuyer: fail("support-core unavailable: syncBuyer"),
    syncTicket: fail("support-core unavailable: syncTicket"),
  };
  server.addService(
    pkg.turnstyle.sync.v1.TenantSyncService.service,
    syncImpl as unknown as UntypedServiceImplementation,
  );

  const port = await new Promise<number>((res, rej) => {
    server.bindAsync(
      "127.0.0.1:0",
      ServerCredentials.createInsecure(),
      (err, p) => (err ? rej(err) : res(p)),
    );
  });

  return {
    port,
    stop: () =>
      new Promise<void>((res) => server.tryShutdown(() => res())),
  };
}
