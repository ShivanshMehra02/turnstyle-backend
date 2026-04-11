// Phase 5: demo data. Optional. Skipped by db:setup:no-seed for production.
import { resolve } from "node:path";
import { runSqlDir } from "./_runSqlDir";

const DIR = resolve(import.meta.dir, "../../../infra/postgres/seed");

if (import.meta.main) {
  runSqlDir("db:seed", DIR)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[support-core db:seed] failed", err);
      process.exit(1);
    });
}
