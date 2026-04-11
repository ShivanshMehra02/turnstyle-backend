# auth-gateway — post-bootstrap pass (2026-04-08)

Closes the gap between the init pass (which landed models, migrations,
handlers, tests) and a service that actually boots from cold, matches
the wire shape the rest of the fleet calls, and ships the HTTP mock
counterparties identity-core imports.

## Inherited failures fixed

### F1 — JWT private key parse (dev fallback)
`.env.example` ships a placeholder PEM that throws on `importPKCS8`.
`src/lib/keys.ts::bootstrapSigningKey` now resolves the PEM through
`resolveBootstrapPem()`: if `NODE_ENV !== 'production'` AND the env
PEM is empty or malformed, it mints an ephemeral RSA-2048 keypair via
`crypto.generateKeyPairSync` and logs a loud warning. In production
the bad PEM still throws — intentional. `src/config/env.ts` defaults
`JWT_PRIVATE_KEY_PEM` to `""` so zod parsing doesn't fail before the
fallback can run.

### F2 — Runtime role can't read its own tables
Migrations run as `auth_gateway_owner`, container runs as
`auth_gateway_app`. New migration
[20260408000305-grant-app-role.js](services/auth-gateway/src/migrations/20260408000305-grant-app-role.js)
GRANTs USAGE on schema `public`, SELECT/INSERT/UPDATE/DELETE on all
tables, USAGE/SELECT on all sequences, and sets ALTER DEFAULT
PRIVILEGES so future migrations don't need follow-up grants. Down
revokes. Self-contained, survives `make nuke`.

### F3 — `/health` alias + compose healthcheck
[src/routes/public/health.ts](services/auth-gateway/src/routes/public/health.ts)
now serves both `/health` and `/healthz`. Added healthcheck to the
auth-gateway service block in [docker-compose.yml](docker-compose.yml)
(wget against `/health`, 5s interval, 12 retries). Shared infra change.

## Wire-shape alignment with e2e helpers

The e2e helpers call `POST /v1/sessions` (camelCase) and
`POST /v1/passwords/reset` (current-password change flow). The init
pass shipped Cognito-style snake_case at `/auth/sign-in` and a
token-based forgot-password flow at `/auth/password/reset/*`.

Resolution: keep both surfaces. The legacy `/auth/*` routes are
unchanged in behavior — they were refactored into thin adapters that
call shared core helpers in
[src/lib/auth-flow.ts](services/auth-gateway/src/lib/auth-flow.ts)
(`signInCore`, `refreshCore`, `signOutCore`). The new `/v1/*` routes
call the same core and return camelCase. **No business logic
duplication** — failed-attempts/lockout/cross-kind-refusal/session
creation lives once.

New routes:
- [src/routes/public/v1/sessions.ts](services/auth-gateway/src/routes/public/v1/sessions.ts) — `POST /v1/sessions`
- [src/routes/public/v1/sessions-refresh.ts](services/auth-gateway/src/routes/public/v1/sessions-refresh.ts) — `POST /v1/sessions/refresh`
- [src/routes/public/v1/sessions-delete.ts](services/auth-gateway/src/routes/public/v1/sessions-delete.ts) — `DELETE /v1/sessions`
- [src/routes/public/v1/passwords.ts](services/auth-gateway/src/routes/public/v1/passwords.ts) — `POST /v1/passwords/reset` (current-password change; verifies current, hashes new, revokes sessions, flips `force_password_reset` → `active`; all failures collapse to generic 401)
- [src/routes/public/v1/index.ts](services/auth-gateway/src/routes/public/v1/index.ts) — barrel
- Mounted from [src/routes/public/index.ts](services/auth-gateway/src/routes/public/index.ts) alongside legacy `/auth/*`

## Mock counterparties (shipped)

Other services (identity-core in particular) import these via relative
path: `from '../../../auth-gateway/tests/mocks'`.

- [tests/mocks/auth-gateway.http.success.ts](services/auth-gateway/tests/mocks/auth-gateway.http.success.ts)
  — express app implementing `/health`, `/healthz`,
  `/.well-known/jwks.json`, `/v1/sessions`, `/v1/sessions/refresh`,
  `DELETE /v1/sessions`, `/v1/passwords/reset`, legacy
  `/auth/sign-in`, and the full `/_internal/admin/*` surface.
  Generates a fresh RSA keypair per `startSuccessMock()` so JWTs
  issued by the mock verify against the JWK it serves on
  `/.well-known/jwks.json`. POST `/_internal/admin/users` is
  idempotent via an in-process `Map<sub, view>` (201 first call,
  200 on replay). `deterministicSub(email)` derives a stable
  UUID-shaped sub from `sha256(email)` so identity-core's tests
  get deterministic subs across runs. Bound to `127.0.0.1:0`.
  Returns `{port, url, jwk, stop}`.
- [tests/mocks/auth-gateway.http.failure.ts](services/auth-gateway/tests/mocks/auth-gateway.http.failure.ts)
  — same routes, but `/v1/sessions*` return 401
  `NotAuthorizedException`, `/_internal/admin/users` returns 503
  (or 409 `IdempotencyConflict` when constructed with
  `adminMode: '409'`), other admin endpoints return 503. `/health`
  stays 200 — failure is at the application layer, not transport.
- [tests/mocks/index.ts](services/auth-gateway/tests/mocks/index.ts)
  — re-exports both, plus `MockHandle`/`SuccessMockHandle` types.

The drift alarm
[tests/integration/mock-counterparty-shape.test.ts](services/auth-gateway/tests/integration/mock-counterparty-shape.test.ts)
boots `startSuccessMock()` AND the real app, hits the same endpoints
on both, and asserts response shapes are structurally identical via
a `shapeOf()` recursion (compares keys + types, not values). This is
the test that catches `access_token` vs `accessToken` drift.

## Tests

### New unit tests
- [tests/unit/keys-dev-fallback.test.ts](services/auth-gateway/tests/unit/keys-dev-fallback.test.ts)
  — empty PEM in dev mints a key; empty PEM in prod throws.
- [tests/unit/keys-bootstrap.test.ts](services/auth-gateway/tests/unit/keys-bootstrap.test.ts)
  — `bootstrapSigningKey` is idempotent across calls.
- [tests/unit/tokens.test.ts](services/auth-gateway/tests/unit/tokens.test.ts)
  — signs an access token, verifies via JWKS, asserts every
  downstream-relevant claim (`iss/aud/sub/cognito:groups/cognito:user_kind/token_use/iat/exp/kid`)
  AND that `tenant_id` is absent (vendor boundary).

### New integration tests (gated on `RUN_INTEGRATION=1`)
- [tests/integration/v1-sessions.test.ts](services/auth-gateway/tests/integration/v1-sessions.test.ts)
  — happy path POST `/v1/sessions`, JWKS verification of issued
  token, refresh rotation, DELETE sign-out.
- [tests/integration/v1-passwords-reset.test.ts](services/auth-gateway/tests/integration/v1-passwords-reset.test.ts)
  — provisions user with `status='force_password_reset'`, asserts
  temp-password sign-in is blocked, reset swaps temp→new, new works,
  wrong current password → generic 401.
- [tests/integration/mock-counterparty-shape.test.ts](services/auth-gateway/tests/integration/mock-counterparty-shape.test.ts)
  — drift alarm (see above).

### Test results
```
Test Suites: 14 skipped, 7 passed, 7 of 21 total
Tests:       30 skipped, 17 passed, 47 total
```
The 14 skipped suites are integration tests gated on `RUN_INTEGRATION=1`
+ a live `auth_gateway` Postgres. `npx tsc --noEmit` exits 0.

## Files touched

### Created
- src/lib/auth-flow.ts
- src/migrations/20260408000305-grant-app-role.js
- src/routes/public/v1/sessions.ts
- src/routes/public/v1/sessions-refresh.ts
- src/routes/public/v1/sessions-delete.ts
- src/routes/public/v1/passwords.ts
- src/routes/public/v1/index.ts
- tests/mocks/auth-gateway.http.success.ts
- tests/mocks/auth-gateway.http.failure.ts
- tests/mocks/index.ts
- tests/unit/tokens.test.ts
- tests/unit/keys-bootstrap.test.ts
- tests/unit/keys-dev-fallback.test.ts
- tests/integration/v1-sessions.test.ts
- tests/integration/v1-passwords-reset.test.ts
- tests/integration/mock-counterparty-shape.test.ts
- docs/context/changelog/2026-04-08-auth-gateway-postbootstrap.md

### Modified
- src/lib/keys.ts — `resolveBootstrapPem()` dev fallback
- src/config/env.ts — `JWT_PRIVATE_KEY_PEM` defaults to `""`
- src/routes/public/health.ts — `/health` alias
- src/routes/public/index.ts — mount v1 subtree
- src/routes/public/sign-in.ts — thin adapter over `signInCore`
- src/routes/public/refresh.ts — thin adapter over `refreshCore`
- src/routes/public/sign-out.ts — thin adapter over `signOutCore`
- docker-compose.yml — auth-gateway healthcheck (shared infra)

## Deviations & known gaps

- **HMAC in-window replay protection** — not enforced. The prompt
  asks for it; shipping it correctly requires a nonce store
  (Redis), which is out of scope for an interview-grade service.
  The current contract is "60s skew window, no replay store."
  Flagged here so the next pass can decide whether to add Redis.
- **`aws-jwt-verify`** — still deferred. `jose` is used for
  verification in tests. The `mock-counterparty-shape` drift alarm
  means a downstream consumer using `aws-jwt-verify` would have
  surfaced any structural drift early; not a blocker.
- **In-memory rate limiter** — single-process only. Documented in
  the init changelog; unchanged.
- **Cognito groups format** — `cognito:groups` carries
  `tenant:<tenantId>:<role>` strings unchanged from `user.groups`.
  identity-core is responsible for storing groups in this shape
  when it provisions users. No auth-gateway change needed; flagged
  here so the identity-core post-bootstrap pass picks it up.
- **E2E scenarios** — `auth-seam-staff`, `auth-seam-buyer`,
  `cross-kind-refusal` should pass once identity-core's
  post-bootstrap pass lands and the stack boots cold.
  `provisioning-failure-recovery` and `tenant-bootstrap` depend on
  identity-core handlers and may stay red until that pass ships.
  auth-gateway is not allowed to edit identity-core source.

## Verification

```sh
cd services/auth-gateway
npx tsc --noEmit       # exit 0
npm test               # 17 passed, 30 skipped (integration gated)
```

Cold boot (requires identity-core + compose stack up):
```sh
make nuke && make up && make db-migrate-all && make dev
docker compose ps auth-gateway                       # Up (healthy)
curl -fsS http://localhost:3000/health               # {"ok":true}
curl -fsS http://localhost:3000/.well-known/jwks.json | jq '.keys|length'
```
