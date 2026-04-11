// Phase 002: pre-Drizzle raw SQL. Creates the auth schema and helper
// functions referenced by Drizzle's CREATE POLICY statements in phase 003.
import { join } from "node:path";
import { runSqlDir } from "./_run-sql-dir";

const dir = join(import.meta.dir, "../../../infra/postgres/002-box-office-schema-core");
await runSqlDir(dir);
console.log("[db:setup] phase 002 complete");
