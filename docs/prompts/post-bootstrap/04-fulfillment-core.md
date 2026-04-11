# Agent prompt — fulfillment-core (post-bootstrap pass)

**Read `docs/prompts/post-bootstrap/00-shared-preamble.md` first.**

You own `services/fulfillment-core/` end-to-end. fulfillment-core
owns `holds`, `event_seats`, and `tickets`. It is the ONLY writer
to those tables. The reserved-vs-GA branch lives here. The init
pass left you with a Sequelize schema and stub gRPC handlers.
Bootstrap got migrations running. **Container does not boot and
`npm test` is broken.**

## Failures inherited from bootstrap (fix these first)

1. **`MODULE_NOT_FOUND` from `dist/index.js` on container start.**
   Same root cause as identity-core: sequelize-typescript model
   field declarations + current `tsconfig.json` produce empty
   class bodies. Apply the same fix you (or the identity-core
   agent) chose: `useDefineForClassFields: false` is the
   sequelize-typescript-recommended path. Verify with
   `npx tsc --noEmit && node -e "require('./dist/index.js')"`.

2. **`sh: jest: command not found` on `npm test`.** `jest` is not
   installed. Either:
   - Add `jest`, `ts-jest`, `@types/jest` to `devDependencies`
     and ship a `jest.config.cjs`, OR
   - Switch to `vitest` (the tooling box-office uses) — likely
     simpler if you're starting fresh.

   Pick one and stay consistent. Update `npm test` script.
   Bootstrap's `make test-unit` invokes `npm test --
   --testPathIgnorePatterns=integration`, so the chosen runner
   must support that flag (jest does, vitest does with
   `--exclude`). Adjust the Makefile target if you switch
   runners.

3. **Migration role split.** Same as identity-core: container
   runs as `nucleus_services`, migrations as `nucleus_owner`.
   Don't fight it.

Once 1+2 are fixed, `docker compose up -d fulfillment-core` must
show `Up` within 30s and `grpcurl -plaintext localhost:50054 list`
must return the FulfillmentCore service.

## Build out (carry-over from init pass)

The full handler list is in
`docs/prompts/init/04-fulfillment-core.md`. Stubs to finish:

- `PlaceHolds` (gRPC) — reserved branch: insert `holds` rows
  pointing at specific `event_seats` (must be `available`),
  flip seats to `held`. Atomic, fails if any seat unavailable.
  GA branch: increment a `holds.quantity` counter against an
  `event_seats` GA pool, fail if oversell.
- `ReleaseHolds` — compensator. Idempotent. Flips `event_seats`
  back to `available`, deletes hold rows.
- `IssueTickets` — converts holds to `tickets`, marks seats
  `sold`. Idempotent.
- `Redeem` — called by scanner-ingest. Flips ticket to
  `redeemed`. Returns `was_already_redeemed=true` on replay
  with the SAME redemption attempt; returns
  `was_already_redeemed=true` + a distinct `redeemed_at` on a
  DIFFERENT scanner attempting to redeem an already-redeemed
  ticket (the double-scan case — flagged for support).
- `SyncTenant` receiver from identity-core — version-guarded.
- The **uniqueness constraint** that prevents oversell on
  reserved seats is a partial unique index on `event_seats`
  status. Verify it survives the migration; the round-1
  candidate trap is testing this under concurrent load.

## Mock counterparties this service must SHIP

fulfillment-core depends on **identity-core (gRPC `SyncTenant`
receiver only — identity calls in)**. It does NOT call
identity-core synchronously. So your mock list is short:

- `identity-core.grpc.success.ts` — implements identity-core's
  surface only insofar as **fulfillment's tests need to simulate
  identity pushing tenants**. Bind to `:0`, accept the push,
  ack.
- `identity-core.grpc.failure.ts` — same, returns errors so the
  retry-from-identity path can be exercised from fulfillment's
  side (mostly: assert fulfillment doesn't crash when identity's
  retry sends a stale version).

**You also need to provide mocks of YOURSELF for box-office and
scanner-ingest.** Those services will import them. Ship as part
of this service's `tests/mocks/` even though they're consumed
externally — keeps the wire shape canonical:

- `fulfillment-core.grpc.success.ts` — `PlaceHolds`,
  `ReleaseHolds`, `IssueTickets`, `Redeem`, all idempotent
  (in-memory map of `{idempotency_key → response}`).
- `fulfillment-core.grpc.failure.ts` — every method returns
  `UNAVAILABLE` by default; per-method override knobs so a
  consumer test can say "PlaceHolds OK, IssueTickets fails".

box-office's and scanner-ingest's tests will import these. List
them in your changelog as "exported mocks".

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `idempotency-key.test.ts`
- `version-guard.test.ts`
- `seat-state-machine.test.ts` — `available → held → sold →
  redeemed`. Illegal transitions throw.
- `oversell-prevention.test.ts` — pure logic test of the unique
  constraint expectation.

### Integration tests (`tests/integration/`)
Real Postgres. Runtime role `nucleus_services`. RLS on.

- `place-holds-reserved-happy.integration.test.ts`
- `place-holds-reserved-conflict.integration.test.ts` — two
  concurrent PlaceHolds calls for the same seat from two
  different orders. Exactly one wins, the other fails cleanly.
  This is the oversell test.
- `place-holds-ga-happy.integration.test.ts`
- `place-holds-ga-oversell.integration.test.ts` — N parallel
  calls into a pool of size N-K, exactly K must fail.
- `release-holds-idempotent.integration.test.ts` — call twice,
  assert second call is no-op and seats stay `available`.
- `issue-tickets-happy.integration.test.ts`
- `issue-tickets-replay.integration.test.ts` — replay returns
  `was_already_*=true`, no second insert.
- `redeem-happy.integration.test.ts`
- `redeem-double-scan.integration.test.ts` — two scanner attempts
  on the same ticket. Second returns `was_already_redeemed=true`
  with the original `redeemed_at`. If the second scanner is a
  DIFFERENT scanner_id, the response includes a flag the
  caller can surface to support.
- `sync-tenant-version-guard.integration.test.ts` — receive a
  stale push, assert no-op success.
- `rls-isolation.integration.test.ts`

### E2E scenarios (touched by this service)

- `order-reserved-happy.test.ts`
- `order-ga-happy.test.ts`
- `order-payment-failed.test.ts` (compensator path)
- `redemption.test.ts`
- `double-scan.test.ts`
- `oversell-stress.test.ts`
- `rls-isolation.test.ts`

## Done when

All eight post-bootstrap criteria green. TS build clean, jest (or
vitest) running, container `Up` from cold `make nuke`, all
integration tests green, exported mocks shipped, e2e scenarios
above pass, changelog filed.
