// box-office entrypoint.
//
// Boot order:
//   1. Load env (validated by @env's zod schema).
//   2. Open Redis connection + BullMQ queues.
//   3. Build gRPC client wrappers (fulfillment + support).
//   4. Construct the OrderSaga with those clients.
//   5. Start the BullMQ workers.
//   6. Start the gRPC server (TenantSyncService receiver).
//   7. Start the Hono HTTP server.
//
// Graceful shutdown drains workers, closes gRPC, closes the DB pool.

import env from "@env";
import { serve } from "bun";
import { logger } from "./lib/logging/logger";
import { closeDb } from "./db";
import { FulfillmentClientWrapper } from "./grpc/clients/fulfillment";
import { SupportClientWrapper } from "./grpc/clients/support";
import { PaymentGatewayClient } from "./sagas/paymentGateway";
import { OrderSaga } from "./sagas/orchestrator";
import { buildServer, startServer } from "./grpc/server";
import { buildApp } from "./http/app";
import { makeRedis, makeQueues } from "./workers/queues";
import { startWorkers } from "./workers";

async function main() {
  logger.info({ port: env.PORT, grpcPort: env.GRPC_PORT }, "box-office boot");

  const redis = makeRedis();
  const queues = makeQueues(redis);

  const fulfillment = new FulfillmentClientWrapper(env.FULFILLMENT_CORE_GRPC_URL);
  const support = new SupportClientWrapper(env.SUPPORT_CORE_GRPC_URL);
  const paymentGateway = new PaymentGatewayClient(env.PAYMENT_GATEWAY_BASE_URL, env.PAYMENT_GATEWAY_API_KEY);
  const saga = new OrderSaga({ fulfillment, support, paymentGateway });

  const workers = await startWorkers(redis, saga, {
    fulfillment,
    support,
    paymentGateway,
    paymentWebhookQueue: queues.paymentWebhook,
  });

  const grpcServer = buildServer();
  await startServer(grpcServer, env.GRPC_PORT);
  logger.info({ port: env.GRPC_PORT }, "gRPC server listening");

  const app = buildApp({
    saga,
    fulfillment,
    paymentWebhookQueue: queues.paymentWebhook,
    queues,
  });
  const httpServer = serve({ port: env.PORT, fetch: app.fetch });
  logger.info({ port: env.PORT }, "HTTP server listening");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    httpServer.stop();
    await Promise.all(workers.map((w) => w.close()));
    await new Promise<void>((resolve) => grpcServer.tryShutdown(() => resolve()));
    fulfillment.close();
    support.close();
    await redis.quit();
    await closeDb();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void main().catch((err) => {
  logger.error({ err }, "fatal boot error");
  process.exit(1);
});
