// Phase 4: post-migration helpers and grants. Runs after Drizzle migrations
// because grants reference table names that don't exist until then.
import { resolve } from "node:path";
import { runSqlDir } from "./_runSqlDir";

const DIR = resolve(
  import.meta.dir,
  "../../../infra/postgres/004-helpers-and-grants",
);

if (import.meta.main) {
  runSqlDir("db:setup-post", DIR)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[support-core db:setup-post] failed", err);
      process.exit(1);
    });
}
