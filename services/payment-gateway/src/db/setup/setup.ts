// Phase 002: pre-Drizzle raw SQL. No-op today (no helper schemas), but
// kept for parity with the other services in case we ever need to add
// pgcrypto extensions or pre-table objects.
import { join } from "node:path";
import { runSqlDir } from "./_run-sql-dir";

const dir = join(import.meta.dir, "../../../infra/postgres/002-payment-gateway-schema-core");
await runSqlDir(dir);
console.log("[db:setup] phase 002 complete");
