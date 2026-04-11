# Agent prompt — auth-gateway (post-bootstrap pass)

**Read `docs/prompts/post-bootstrap/00-shared-preamble.md` first.**
It carries forward all rules from the init pass and defines the
mock-counterparty pattern you must follow.

You own `services/auth-gateway/` end-to-end. The init pass left you
with models, migrations, an HMAC middleware, and a route file tree.
The bootstrap pass got the database created and migrations applied.
**The container does not boot.** Fix that, finish the handlers,
ship the test suite.

## Failures inherited from bootstrap (fix these first)

1. **`error:0680008E:asn1 encoding routines::not enough data` on
   start.** `src/lib/keys.ts::bootstrapSigningKey` reads
   `JWT_PRIVATE_KEY_PEM` from env. The bootstrap `.env.example`
   ships a placeholder string, not a real PEM. Generate a real
   dev keypair and either (a) commit a dev-only PEM into
   `.env.example` with a loud "DEV ONLY" comment, or (b) have
   `bootstrapSigningKey` fall back to generating a fresh key in
   dev when the env var is empty/invalid AND `NODE_ENV !==
   'production'`. Document the choice.
2. **`permission denied for table jwks_keys` (pre-grant fix).**
   Migrations run as `auth_gateway_owner` and create tables with
   default privileges. The container runs as `auth_gateway_app`.
   Bootstrap manually granted privileges in the live DB to unblock
   testing — that fix does NOT survive `make nuke`. Fold it into
   either (a) a new sequelize migration that runs `GRANT
   USAGE/SELECT/INSERT/UPDATE/DELETE ... TO auth_gateway_app` and
   `ALTER DEFAULT PRIVILEGES FOR ROLE auth_gateway_owner ... GRANT
   ... TO auth_gateway_app`, or (b) extend
   `infra/postgres/init/01-roles.sql` to set those default
   privileges before the database exists. (a) is preferred — keep
   the auth_gateway DB self-contained.
3. **Migration assets in the runtime image.** Already shipped by
   bootstrap (`COPY --from=build /app/.sequelizerc` etc.). Verify
   on rebuild and don't regress.

Once 1+2 are fixed, `docker compose up -d auth-gateway` must show
`Up` (not `Restarting`) within 10s and `curl
http://localhost:3000/health` must return 200.

## Build out (carry-over from init pass — finish what's stubbed)

The full handler list is in
`docs/prompts/init/01-auth-gateway.md` §"What to build". Do not
re-read it half-heartedly — every bullet under "Public handlers"
and "Internal admin handlers" is in scope. The acceptance criteria
have not changed.

Specific things the init pass left as stubs and you should expect
to write fresh:

- `POST /sign-in` (with `kind` enforcement, argon2id verify,
  failed-attempt lockout)
- `POST /refresh` (rotation in one tx)
- `POST /sign-out` (idempotent revoke)
- `POST /password/reset/request` and `/confirm`
- `POST /_internal/admin/users` (idempotent on `sub`, 200 same body
  / 409 different body)
- `PATCH /_internal/admin/users/:sub`
- `POST /_internal/admin/users/:sub/password|disable|enable`
- `DELETE /_internal/admin/users/:sub`
- In-memory rate limiter on `/sign-in` and
  `/password/reset/request`
- JWKS publication at `/.well-known/jwks.json`

## Mock counterparties this service must SHIP

auth-gateway has no upstream gRPC dependencies — it sits at the
edge. But **other services mock auth-gateway**, so you owe the
fleet two reference HTTP mocks under
`services/auth-gateway/tests/mocks/`:

- `auth-gateway.http.success.ts` — a tiny `fastify` app that
  implements `/sign-in`, `/refresh`, `/sign-out`,
  `/.well-known/jwks.json`, and the full `/_internal/admin/*`
  surface with deterministic happy responses (sub = sha256(email),
  signed JWT using a fixed test key whose JWK matches the
  published JWKS).
- `auth-gateway.http.failure.ts` — same routes, but `/sign-in`
  returns 401, `/refresh` returns 401, internal admin returns 503
  on POST and 409 on the second-call-with-different-body case.

These two files are imported by **identity-core's** integration
tests when it exercises `AuthGatewayClient`. Coordinate the import
path via your service's `package.json` `exports` or just publish
them as plain `.ts` files identity-core relative-imports — Abhi's
choice. Either way, ship both files and reference them in your
changelog.

You also need a **mock for the test suite to verify the
shape**: an integration test that boots `auth-gateway.http.success`
in-process, points an HTTP client at it, and asserts the wire
shape matches the real handler. This catches drift between the
real service and the mock.

## Tests — REQUIRED

### Unit tests (`tests/unit/`)
- `hmac.test.ts` — accepts valid signature, rejects bad sig,
  rejects >60s skew, rejects in-window replay.
- `passwords.test.ts` — argon2id round trip; reject on wrong pw.
- `tokens.test.ts` — sign/verify; assert `iss`, `aud`, `sub`,
  `cognito:groups`, `token_use`, `exp`, `iat`. No `tenant_id`.
- `keys.test.ts` — `bootstrapSigningKey` is idempotent.
- `db-guard.test.ts` — throws on wrong `current_database()`.
- `rate-limit.test.ts` — N rapid requests, asserts 429 after
  threshold, asserts decay after window.

### Integration tests (`tests/integration/`)
Run against the real `auth_gateway` Postgres DB via the bootstrap
compose stack. Use a fresh `tenant`-less schema reset between
tests (truncate users + sessions, leave jwks_keys).

- `sign-in-flow.integration.test.ts` — happy + wrong-kind +
  wrong-pw + lockout-after-N (423).
- `refresh-flow.integration.test.ts` — sign in → refresh →
  old-token-fails → new-token-works → sign-out → revoked.
- `internal-admin.integration.test.ts` — every admin endpoint,
  signed with real HMAC. Idempotency contract: same `sub` + same
  body = 200, same `sub` + different body = 409.
- `jwks.integration.test.ts` — publish JWKS, mint a token, verify
  with `aws-jwt-verify` (proves wire compat for downstream).
- `cross-kind-refusal.integration.test.ts` — buyer cannot sign in
  as staff and vice versa.
- `mock-counterparty-shape.integration.test.ts` — boots the
  success mock in-process, hits every endpoint, asserts the
  response shape matches what the real handler returns. Drift
  alarm.

### E2E scenarios (touched by this service)

These live in `tests/e2e/scenarios/` (root). Your job is to make
them pass:

- `auth-seam-buyer.test.ts`
- `auth-seam-staff.test.ts`
- `cross-kind-login-refused.test.ts`
- `provisioning-failure-recovery.test.ts` (jointly with
  identity-core)
- `tenant-bootstrap.test.ts` (jointly with identity-core +
  support-core)

## Done when

Everything in the post-bootstrap shared preamble's "What done means"
is true for this service. Container boots clean from `make nuke`,
all unit + integration tests green, both mock counterparties
shipped, the five e2e scenarios above pass, changelog entry filed
at `docs/context/changelog/YYYY-MM-DD-auth-gateway-postbootstrap.md`.
