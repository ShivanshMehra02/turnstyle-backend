// Demo seed. Idempotent (every INSERT is ON CONFLICT DO NOTHING).
import { join } from "node:path";
import { runSqlDir } from "./_run-sql-dir";

const dir = join(import.meta.dir, "../../../infra/postgres/seed");
await runSqlDir(dir);
console.log("[db:seed] complete");
