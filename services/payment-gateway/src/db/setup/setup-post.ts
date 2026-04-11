// Phase 004: post-migration grants. Hands runtime privileges to
// nucleus_services after Drizzle has created all tables.
import { join } from "node:path";
import { runSqlDir } from "./_run-sql-dir";

const dir = join(import.meta.dir, "../../../infra/postgres/004-helpers-and-grants");
await runSqlDir(dir);
console.log("[db:setup] phase 004 complete");
