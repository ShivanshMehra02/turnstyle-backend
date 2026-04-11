# Agent prompt — identity-core (post-bootstrap pass)

**Read `docs/prompts/post-bootstrap/00-shared-preamble.md` first.**

You own `services/identity-core/` end-to-end. This service is the
source of truth for `tenants`, `users`, `memberships`, `buyers`,
and the head of the state-sync push chain. The init pass left you
with a complete schema and stub handlers. The bootstrap pass got
your migrations running. **Your container does not boot.**

## Failures inherited from bootstrap (fix these first)

1. **`MODULE_NOT_FOUND` from `dist/index.js` on container start.**
   `npm run build` (`tsc`) is silently emitting broken JS because
   sequelize-typescript model fields use the `declare` modifier in
   a way that's incompatible with the current `tsconfig.json`
   target. Symptoms: model files compile to empty class bodies,
   `import` chains fail at runtime.

   Fix one of:
   - Set `useDefineForClassFields: false` in `tsconfig.json` (the
     sequelize-typescript-recommended path), OR
   - Remove the `declare` modifier from every model field and use
     decorator-only declarations, OR
   - Bump tsconfig `target` to `ES2022` and add
     `experimentalDecorators: true` + `emitDecoratorMetadata:
     true` if not already set.

   Pick the option that requires the fewest model edits. Verify
   with `npx tsc --noEmit && node -e
   "require('./dist/index.js')"` before declaring it fixed.

2. **Unit tests fail to compile** for the same TS reason.
   Re-run `npm test` after the fix.

3. **Migration role.** Bootstrap injects
   `DB_USERNAME=nucleus_owner` only for `npm run db:migrate` via
   the Makefile. The running container uses the `nucleus_services`
   runtime role (set by docker-compose `environment:` block). Do
   NOT change either — that split is the whole point. If a
   handler test expects to write through `nucleus_owner`, the test
   is wrong.

Once 1 is fixed, `docker compose up -d identity-core` must show
`Up` within 30s and `grpcurl -plaintext localhost:50053
list` must return the IdentityCore service.

## Build out (carry-over from init pass)

The full handler list is in `docs/prompts/init/02-identity-core.md`.
The init pass left these as stubs:

- `CreateTenant` (gRPC) — saga that provisions in identity-core,
  pushes to support-core (FIRST), then box-office, fulfillment-core,
  scanner-ingest. Commit-first; on remote failure, mark
  `provisioning_status='failed'` and let the reconciler drive.
- `InviteStaff` — creates `users` row, `memberships` row, calls
  `auth-gateway` `POST /_internal/admin/users` with HMAC,
  commit-first.
- `CreateBuyer` — creates `users` (kind='buyer') + `buyers` row,
  calls auth-gateway internal admin.
- `SignUpBuyer` (HTTP, public) — same pipe but exposed publicly
  with rate limit.
- Sync push helpers — version-stamped, retry-on-failure,
  reconciler.
- `SyncTenant` receivers from upstream (none for identity-core —
  it's the head).

## Mock counterparties this service must SHIP

identity-core depends on **auth-gateway (HTTP)** and pushes to
**support-core, box-office, fulfillment-core, scanner-ingest
(gRPC `Sync*`)**. Ship under
`services/identity-core/tests/mocks/`:

- `auth-gateway.http.success.ts` — fastify app implementing
  `/_internal/admin/users` (POST 201, idempotent same-body 200,
  different-body 409), `/disable`, `/enable`, `/password`,
  `DELETE`. Validate HMAC like the real one.
- `auth-gateway.http.failure.ts` — same routes, returns 503 on
  POST, returns ECONNREFUSED-equivalent (close the socket).
- `support-core.grpc.success.ts` — `@grpc/grpc-js` server
  implementing `support-core/proto/server/sync.proto`'s
  `SyncTenant` returning `was_already_synced=false` then `=true`
  on replay (track in-memory by version).
- `support-core.grpc.failure.ts` — same proto, returns
  `UNAVAILABLE`.
- `box-office.grpc.success.ts` / `.failure.ts` — same shape, for
  `box-office`'s `SyncTenant`.
- `fulfillment-core.grpc.success.ts` / `.failure.ts`
- `scanner-ingest.grpc.success.ts` / `.failure.ts`

Each `startMock(kind)` returns `{ port, stop }`. Bind to `:0`. The
real client classes (`SupportServiceClient` etc. — proto service
name is `turnstyle.support.v1.SupportService`) are constructed
against `localhost:${port}` — do NOT mock the client class itself.

If auth-gateway already ships its own success/failure HTTP mocks
under `services/auth-gateway/tests/mocks/`, prefer importing them
via relative path so there's one source of truth. If that creates
a cross-service import you don't like, copy the file with a
header comment pointing at the original.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `idempotency.test.ts` — `{op}:{order_id}:{attempt_n}` parser,
  collision detection.
- `version-guard.test.ts` — `incoming.version <= local.version`
  returns no-op success, never throws.
- `hmac-signer.test.ts` — produces a header that the
  `requireHmac` reference implementation accepts.
- `state-machine.test.ts` — `provisioning_status` transitions:
  `pending → succeeded`, `pending → failed → succeeded`. No
  illegal transitions.

### Integration tests (`tests/integration/`)
Real Postgres via compose. Run as `nucleus_services`. Use
`SET LOCAL app.tenant_id` / `app.user_id` per tx.

- `create-tenant-happy.integration.test.ts` — boot success mocks
  for support-core/box-office/fulfillment-core/scanner-ingest +
  auth-gateway. Call `CreateTenant`. Assert: row in `tenants`,
  4 successful sync versions stamped, `provisioning_status=
  succeeded`.
- `create-tenant-support-fails.integration.test.ts` — same, but
  with support-core mock = failure. Assert: `tenants` row
  committed, `provisioning_status=failed`, no push to box-office
  attempted (chain stops at first failure), reconciler marks
  retry. Then swap mock to success and run reconciler — assert
  flips to succeeded.
- `invite-staff-auth-fails.integration.test.ts` — auth-gateway
  mock = failure. Assert `users` + `memberships` committed,
  `provisioning_status=failed`, support-core ticket filed (via
  support mock), no rollback. Swap to success, reconciler heals.
- `idempotent-replay.integration.test.ts` — call `CreateTenant`
  twice with the same idempotency key. Second call returns
  `was_already_*=true`, no second auth-gateway call observed by
  the mock.
- `rls-isolation.integration.test.ts` — two tenants. Query users
  for tenant A under `app.tenant_id=A`, assert tenant B's users
  invisible.
- `sync-version-guard.integration.test.ts` — receive a stale
  `SyncTenant` from upstream (n/a for head, so test the HELPERS
  identity-core uses to call `Sync*` on downstream — that they
  emit monotonically increasing versions).

### E2E scenarios (touched by this service)

- `tenant-bootstrap.test.ts`
- `tenant-bootstrap-failure.test.ts`
- `auth-seam-buyer.test.ts`
- `auth-seam-staff.test.ts`
- `cross-kind-login-refused.test.ts`
- `provisioning-failure-recovery.test.ts`
- `rls-isolation.test.ts`

## Done when

All eight criteria from the post-bootstrap shared preamble are
green. Specifically: container boots clean from `make nuke`,
`npx tsc --noEmit` clean, `npm test` green, every gRPC dependency
has both success+failure mocks, the seven e2e scenarios above pass,
changelog filed at `docs/context/changelog/YYYY-MM-DD-identity-core-postbootstrap.md`.
