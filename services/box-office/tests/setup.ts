// Bun test preload — runs once before any test file is imported.
//
// The Zod schema in `src/config/env.ts` runs at module-load time, and
// every test file (unit OR integration) eventually pulls in something
// that imports `@env`. If `DATABASE_URL` is missing the schema throws,
// leaving the env module in an uninitialized state — and then the next
// importer (typically `src/lib/logging/logger.ts:5`) hits a TDZ on
// `env.NODE_ENV`. That's the source of the "2 unit failures" the
// post-bootstrap prompt called out.
//
// Resolution: when no DATABASE_URL is set in the environment we plant a
// dev-only placeholder so the schema parses cleanly. Real integration
// tests still need the real DATABASE_URL — those gate themselves on
// `process.env.SKIP_INTEGRATION` and `process.env.DATABASE_URL` (see
// `tests/integration/*.test.ts`). The placeholder is never used to
// connect; it just lets the module graph load.
//
// Wired via `bunfig.toml` `[test] preload`.

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL =
    "postgresql://test:test@127.0.0.1:5432/box_office_test";
}
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "test";
}
