// Phase 004: post-Drizzle raw SQL. Replaces stub helper functions with
// the real implementations and grants table-level privileges to the
// runtime roles. See infra/postgres/004-helpers-and-grants/.
import { join } from "node:path";
import { runSqlDir } from "./_run-sql-dir";

const dir = join(import.meta.dir, "../../../infra/postgres/004-helpers-and-grants");
await runSqlDir(dir);
console.log("[db:setup-post] phase 004 complete");
