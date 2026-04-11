// In-process gRPC harness. Two processes is overkill for unit tests
// but the prompt is explicit that we need a real testServer +
// testClient pair so the wire format is exercised. We bind the server
// to 127.0.0.1:0 (kernel-assigned port) and hand the caller back a
// dynamic client constructed from the same proto loader the
// production server uses.

import * as grpc from "@grpc/grpc-js";
import {
  FulfillmentService,
  TenantSyncService,
} from "../../src/grpc/proto-loader";
import { fulfillmentServiceImpl } from "../../src/grpc/service/fulfillment.service";
import { tenantSyncServiceImpl } from "../../src/grpc/service/sync.service";

export interface TestRig {
  server: grpc.Server;
  port: number;
  fulfillmentClient: any;
  syncClient: any;
  shutdown(): Promise<void>;
}

export async function startTestServer(): Promise<TestRig> {
  const server = new grpc.Server();
  server.addService(FulfillmentService.service, fulfillmentServiceImpl);
  server.addService(TenantSyncService.service, tenantSyncServiceImpl);

  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync(
      "127.0.0.1:0",
      grpc.ServerCredentials.createInsecure(),
      (err, p) => (err ? reject(err) : resolve(p))
    );
  });

  const fulfillmentClient = new FulfillmentService(
    `127.0.0.1:${port}`,
    grpc.credentials.createInsecure()
  );
  const syncClient = new TenantSyncService(
    `127.0.0.1:${port}`,
    grpc.credentials.createInsecure()
  );

  return {
    server,
    port,
    fulfillmentClient,
    syncClient,
    async shutdown() {
      fulfillmentClient.close();
      syncClient.close();
      await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
    },
  };
}

/**
 * Promisified unary call. The dynamic client uses lowerCamelCase method
 * names; we wrap each call in a Promise so tests can `await` them.
 */
export function call<T = any>(
  client: any,
  method: string,
  request: object
): Promise<T> {
  return new Promise((resolve, reject) => {
    client[method](request, (err: Error | null, res: T) => {
      if (err) return reject(err);
      resolve(res);
    });
  });
}
