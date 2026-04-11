// support-core entrypoint.
//
// Boot order:
//   1. Verify env (already validated at module load by config/env.ts).
//   2. Open the Postgres pool (lazy via first query, but we ping readyz).
//   3. Build + start the gRPC server (SupportService + TenantSyncService).
//   4. Build + start the Hono HTTP app on env.PORT.
//   5. Start BullMQ workers (SLA scanner). Reconciliation lives in
//      identity-core, NOT here — see docs/context/03-state-sync.md.
//   6. Install SIGINT/SIGTERM handlers for graceful shutdown.
import env from "./config/env";
import { closeDb, db } from "./db";
import { sql } from "drizzle-orm";
import { buildGrpcServer, startGrpcServer, stopGrpcServer } from "./grpc/server";
import { buildHttpApp } from "./http/app";
import { logger } from "./lib/logging/logger";
import { startWorkers, stopWorkers, type WorkerHandles } from "./workers";

async function main(): Promise<void> {
  // Sanity-ping the DB so a misconfigured DATABASE_URL fails fast at boot
  // instead of on the first inbound request.
  await db.execute(sql`SELECT 1`);
  logger.info("db reachable");

  const grpc = buildGrpcServer();
  await startGrpcServer(grpc);

  const app = buildHttpApp();
  const httpServer = Bun.serve({
    port: env.PORT,
    fetch: app.fetch,
  });
  logger.info({ port: httpServer.port }, "http server listening");

  let workers: WorkerHandles | null = null;
  try {
    workers = startWorkers();
  } catch (err) {
    // Workers are best-effort at boot — log and continue so the API stays
    // up even if Redis is briefly unavailable.
    logger.error({ err }, "failed to start workers");
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "shutting down");
    try {
      await stopGrpcServer(grpc);
      httpServer.stop();
      if (workers) await stopWorkers(workers);
      await closeDb();
    } catch (err) {
      logger.error({ err }, "shutdown error");
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  logger.info(
    { http: env.PORT, grpc: env.GRPC_PORT },
    "[support-core] ready",
  );
}

main().catch((err) => {
  logger.error({ err }, "[support-core] fatal boot error");
  process.exit(1);
});
