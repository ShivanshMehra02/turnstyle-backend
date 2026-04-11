// bun:test preload (wired via bunfig.toml).
//
// Two jobs:
//
//   1. Load `.env.test` into process.env BEFORE any other module evaluates.
//      `bun test` does NOT auto-load dotenv files (only `bun run …` does),
//      so without this the zod schema in src/config/env.ts throws on the
//      first import. The whole suite explodes with a cryptic ZodError that
//      masks every real test failure.
//
//   2. Sanity-check that DATABASE_URL points at the runtime role
//      (`nucleus_services`), NOT the owner role (`nucleus_owner`). The
//      post-bootstrap rule (see docs/prompts/post-bootstrap/00-shared-preamble.md
//      §"Non-negotiable rules") is unambiguous: tests that pass against the
//      owner role are lying, because owner bypasses RLS. If we ever boot
//      against an owner URL we want to fail loud here, not let RLS quietly
//      no-op and turn a green bar into a false negative.
//
// We use the synchronous fs API on purpose: this preload runs before the
// async runtime is fully spun up, and bun's import hook resolves
// `tests/setup.ts` synchronously. A blocking readFile is fine — the file
// is small and only loaded once per test run.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const envPath = resolve(import.meta.dir, "..", ".env.test");

if (existsSync(envPath)) {
  const body = readFileSync(envPath, "utf8");
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    // Strip surrounding quotes if present.
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    // Don't override values the operator already set in their shell — that's
    // how CI overrides work (export DATABASE_URL=... before bun test).
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

// Belt-and-braces: refuse to run tests as nucleus_owner. The test suite
// asserts RLS behavior, and RLS is silently disabled for the owner role.
// A green bar against the owner role is a lie.
const dbUrl = process.env.DATABASE_URL ?? "";
if (dbUrl.includes("nucleus_owner")) {
  throw new Error(
    "[tests/setup] DATABASE_URL points at nucleus_owner — tests must run as " +
      "nucleus_services so RLS is enforced. See post-bootstrap shared preamble.",
  );
}
