// identity-core entrypoint.
//
// Wires:
//   - Sequelize DB connection
//   - gRPC IdentityService server (port GRPC_PORT)
//   - HTTP REST server (port PORT) — thin adapter over the domain
//     services; consumed by admin-ui and the e2e suite. See
//     src/http/app.ts for the routed surfaces.
//   - BullMQ workers for tenant provisioning + membership/buyer sync
//   - Hourly reconciliation loop
//   - Graceful shutdown on SIGTERM/SIGINT

import 'reflect-metadata';
import type { Server as HttpServer } from 'node:http';
import * as grpc from '@grpc/grpc-js';
import env from '@env';
import logger from '@/lib/logger';
import sequelize from '@/db/sequelize';
import { buildGrpcServer } from '@/grpc/service/identity.service';
import { buildHttpApp } from '@/http/app';
import { startWorkers, closeQueues } from '@/workers/queue';
import { startReconciliationLoop } from '@/workers/reconciler';
import { closeSyncClients } from '@/grpc/clients/sync.client';

async function main() {
  await sequelize.authenticate();
  logger.info('database connected');

  const server = buildGrpcServer();
  const bindAddr = `0.0.0.0:${env.GRPC_PORT}`;
  await new Promise<void>((resolve, reject) => {
    server.bindAsync(bindAddr, grpc.ServerCredentials.createInsecure(), (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
  logger.info({ addr: bindAddr }, 'gRPC IdentityService listening');

  const httpApp = buildHttpApp();
  const httpServer: HttpServer = await new Promise((resolve, reject) => {
    const s = httpApp.listen(env.PORT, '0.0.0.0', () => resolve(s));
    s.once('error', reject);
  });
  logger.info({ port: env.PORT }, 'HTTP REST surface listening');

  const workers = startWorkers();
  logger.info({ count: workers.length }, 'BullMQ workers started');

  const reconciliationTimer = startReconciliationLoop();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    clearInterval(reconciliationTimer);
    await new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await closeQueues(workers);
    closeSyncClients();
    await sequelize.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error({ err: err.message, stack: err.stack }, 'fatal startup error');
  process.exit(1);
});
