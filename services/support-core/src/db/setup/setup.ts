// Phase 2: schema-core. Creates the auth schema + helper functions that the
// Drizzle migration's RLS policies reference. Must run before migrate.ts.
import { resolve } from "node:path";
import { runSqlDir } from "./_runSqlDir";

const DIR = resolve(
  import.meta.dir,
  "../../../infra/postgres/002-support-core-schema-core",
);

if (import.meta.main) {
  runSqlDir("db:setup", DIR)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[support-core db:setup] failed", err);
      process.exit(1);
    });
}
