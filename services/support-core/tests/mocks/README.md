# support-core mock counterparties

These files are **wire-level fixtures consumed by other services' tests**
(primarily identity-core's reconciler / failure-path integration tests).
They spin up a real `@grpc/grpc-js` `Server` bound to `127.0.0.1:0`,
load the actual `support.proto` + `sync.proto` via `@grpc/proto-loader`,
and respond with canned-but-realistic proto messages. The consuming
service points its real gRPC client at the returned port and gets back
real serialization, real status codes, real trailers — without dragging
in support-core's database, RLS, BullMQ workers, or auth layer.

## Why this exists

The post-bootstrap rules require every cross-service gRPC dependency to
have **success and failure mock counterparties**, and they must live
inside the *target* service's tree (not the consumer's). That way:

1. There is exactly one source of truth for "what does support-core's
   wire surface actually look like."
2. When support-core's behavior shifts, the mocks shift with it — and
   the consuming services' tests start failing on the same commit, not
   three weeks later in production.
3. Consumer tests don't need to maintain a parallel understanding of
   support-core's RPC shapes.

## Hard rules

- **Do not import from `services/support-core/src/`.** The whole point
  of this pattern is to keep the mock decoupled from the production
  implementation. Touching `src/` would couple identity-core's tests to
  support-core's DB layer, sync workers, auth interceptor, etc. — the
  exact thing this pattern prevents.
- **The proto files are the only shared surface.** They live under
  `services/support-core/proto/{server,common}` and are loaded by both
  files via `@grpc/proto-loader`. If a proto changes, the mocks may
  need updating; that's working as intended.
- **State is per-server-instance.** Each `startMock()` call returns a
  fresh server with fresh `Map`s, so tests are independent. Replay
  semantics (FileTicket idempotency, version-guard NOOP_STALE) are
  scoped to a single mock instance.

## Files

- `support-core.grpc.success.ts` — happy path. `FileTicket` is
  idempotent on `correlation_id` (replay returns
  `was_already_filed=true`); the four `Sync*` RPCs run a real
  version-guard so a stale incoming `version` returns `NOOP_STALE`.
- `support-core.grpc.failure.ts` — every RPC returns
  `status.UNAVAILABLE` with a minimal trailer. Use this to drive a
  consumer's retry / circuit-breaker / dead-letter logic.
- `index.ts` — `startMock(kind)` factory. Prefer this over importing the
  individual files.

## Usage

```ts
import { startMock } from "../../../../support-core/tests/mocks";

const mock = await startMock("success");
try {
  const client = new SupportServiceClient(
    `127.0.0.1:${mock.port}`,
    credentials.createInsecure(),
  );
  // ... drive your scenario ...
} finally {
  await mock.stop();
}
```
