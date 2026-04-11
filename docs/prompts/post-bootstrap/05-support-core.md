# Agent prompt — support-core (post-bootstrap pass)

**Read `docs/prompts/post-bootstrap/00-shared-preamble.md` first.**

You own `services/support-core/` end-to-end. support-core is the
**first** downstream in the state-sync push chain — identity-core
cannot complete a tenant bootstrap without it. It owns
`tickets` (the support tickets, not event tickets — naming
collision is intentional and called out in the docs) and the
projection of `tenants`/`users`/`memberships` it maintains via
sync push. The init pass left you with a Drizzle schema and stub
gRPC handlers. Bootstrap got the container booting and migrations
running. **21 unit tests fail.**

## Failures inherited from bootstrap (fix these first)

1. **21 unit test failures** in `npm test`. These are likely a
   mix of (a) DB connection / env validation now that the env
   was reshaped by bootstrap, (b) assumptions about being able
   to write as `nucleus_owner` from app code (the container now
   runs as `nucleus_services`), (c) missing `SET LOCAL
   app.tenant_id` in tests that worked before RLS was enforced.
   Triage in that order. Do NOT mute them. Each fix should be
   one of: fix the test setup (load env, set GUCs), fix the
   query (use the runtime role correctly), or fix the assertion
   (was wrong about what RLS allows).
2. **Container boots but the sync receiver has never been
   exercised end-to-end.** Verify `grpcurl -plaintext
   localhost:50052 list` shows `turnstyle.support.v1.SupportService`
   (the proto name — "SupportCore" is the service-level name and
   never appears on the wire).
3. **`DATABASE_URL` env override** is in
   `docker-compose.yml`. Runtime role is `nucleus_services`.

## Build out (carry-over from init pass)

Full handler list in `docs/prompts/init/05-support-core.md`. Stubs
to finish:

- `SyncTenant` receiver — version-guarded. Inserts/updates the
  local projection of `tenants`. Returns `was_already_synced`.
  This is the **first** call in the chain — if this fails,
  identity-core does NOT proceed to box-office.
- `SyncUser` / `SyncMembership` receivers — same pattern.
- `FileTicket` (gRPC, internal) — called by identity-core when
  a provisioning failure happens. Creates a support ticket row
  with the failure context. Idempotent on the
  `{provisioning_attempt_id}` key.
- `ListTickets` / `GetTicket` / `UpdateTicketStatus` — public
  staff-facing API.
- `SyncTenant` from box-office (no — chain doesn't reverse) —
  N/A. Confirm the chain direction in `03-state-sync.md`.

## Mock counterparties this service must SHIP

support-core has **no upstream gRPC dependencies**. It only
**receives** sync pushes and `FileTicket` calls. Your mock
obligations:

- Ship a **support-core mock** for identity-core's tests:
  `support-core.grpc.success.ts` — `SyncTenant`, `SyncUser`,
  `SyncMembership`, `FileTicket`, all idempotent. And
  `.failure.ts` returning `UNAVAILABLE`. These live under
  `services/support-core/tests/mocks/` and are imported by
  identity-core's integration tests.
- No outbound mocks needed.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
Fix the 21 inherited failures, then add:
- `version-guard.test.ts`
- `idempotency-key.test.ts`
- `ticket-state-machine.test.ts` — `open → in_progress → resolved
  → closed`.

### Integration tests (`tests/integration/`)
Real Postgres. `nucleus_services`. RLS on.

- `sync-tenant-receiver-happy.integration.test.ts` — receive a
  push, assert local projection updated, version stamped,
  `was_already_synced=false`. Replay → `=true`, no row change.
- `sync-tenant-stale-version.integration.test.ts` — receive
  version N, then version N-1. Assert no-op success, no
  downgrade.
- `sync-user-receiver.integration.test.ts`
- `sync-membership-receiver.integration.test.ts`
- `file-ticket-happy.integration.test.ts` — file a ticket,
  assert row, assert HMAC required, assert idempotent on
  `provisioning_attempt_id`.
- `list-tickets-rls.integration.test.ts` — file tickets for two
  tenants, assert tenant A's staff cannot see tenant B's
  tickets.
- `update-ticket-status.integration.test.ts` — happy path +
  illegal transition rejected.
- `rls-isolation.integration.test.ts`

### E2E scenarios (touched by this service)

- `tenant-bootstrap.test.ts`
- `tenant-bootstrap-failure.test.ts`
- `provisioning-failure-recovery.test.ts`
- `rls-isolation.test.ts`

## Done when

All eight post-bootstrap criteria green. 21 unit failures fixed,
all integration tests green, support-core success+failure mocks
shipped under `tests/mocks/` for identity-core to consume,
e2e scenarios above pass, changelog at
`docs/context/changelog/YYYY-MM-DD-support-core-postbootstrap.md`.
