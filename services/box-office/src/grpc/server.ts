// Assembles the gRPC server. box-office only exposes one service over
// gRPC: TenantSyncService (the receiver from identity-core). Everything
// else is REST.

import "./bun-http2-fix"; // must be first — patches http2 before grpc-js loads
import * as grpc from "@grpc/grpc-js";
import { registerTenantSyncService } from "./service/tenantSyncService";

export function buildServer(): grpc.Server {
  const server = new grpc.Server();
  registerTenantSyncService(server);
  return server;
}

export function startServer(server: grpc.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.bindAsync(
      `0.0.0.0:${port}`,
      grpc.ServerCredentials.createInsecure(),
      (err) => {
        if (err) reject(err);
        else resolve();
      },
    );
  });
}
