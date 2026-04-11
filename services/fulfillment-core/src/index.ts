// fulfillment-core entrypoint.
//
// Wires Express (minimal admin REST), the gRPC FulfillmentService server,
// the gRPC TenantSyncService receiver, and the SupportService client.

import "reflect-metadata";
import express from "express";
import * as grpc from "@grpc/grpc-js";
import { ReflectionService } from "@grpc/reflection";
import env from "./config/env";
import { sequelize, pingDb } from "./db";
import { logger } from "./lib/logger";
import {
  FulfillmentService,
  TenantSyncService,
  serverReflectionDef,
} from "./grpc/proto-loader";
import { fulfillmentServiceImpl } from "./grpc/service/fulfillment.service";
import { tenantSyncServiceImpl } from "./grpc/service/sync.service";

export function buildGrpcServer(): grpc.Server {
  const server = new grpc.Server();
  server.addService(FulfillmentService.service, fulfillmentServiceImpl);
  server.addService(TenantSyncService.service, tenantSyncServiceImpl);
  // Reflection so `grpcurl -plaintext localhost:50054 list` works.
  // The post-bootstrap prompt names this as a hard boot gate.
  new ReflectionService(serverReflectionDef).addToServer(server);
  return server;
}

export function buildHttpApp(): express.Express {
  const app = express();
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  return app;
}

async function main() {
  await pingDb();

  const httpApp = buildHttpApp();
  httpApp.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, "http listening");
  });

  const grpcServer = buildGrpcServer();
  grpcServer.bindAsync(
    `0.0.0.0:${env.GRPC_PORT}`,
    grpc.ServerCredentials.createInsecure(),
    (err) => {
      if (err) {
        logger.error({ err }, "grpc bind failed");
        process.exit(1);
      }
      logger.info({ port: env.GRPC_PORT }, "grpc listening");
    }
  );

  const shutdown = async () => {
    grpcServer.tryShutdown(() => {});
    await sequelize.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
