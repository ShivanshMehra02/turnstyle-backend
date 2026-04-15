// Success-path HTTP mock for auth-gateway. Other services
// (identity-core in particular) import startSuccessMock() from
// tests/mocks and point their real HTTP client at it. The point of
// the pattern is to exercise the real client + serialization +
// HMAC + error mapping against a server that happens to be canned.
//
// Wire shape MUST match the real handlers in src/routes/. The
// `mock-counterparty-shape` integration test boots this mock AND
// the real service and asserts the shapes are structurally equal —
// it is the drift alarm. If you change a handler response, change
// it here too or that test will fail.
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import { SignJWT, exportJWK, importPKCS8, type JWK } from 'jose';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

export interface MockHandle {
  port: number;
  url: string;
  jwk: JWK;
  stop: () => Promise<void>;
}

interface MockState {
  // sub -> last canned response, used for POST /users idempotency.
  users: Map<string, Record<string, unknown>>;
}

// One in-memory keypair per mock instance. Generated fresh on each
// startSuccessMock() so a test that boots two mocks doesn't get
// cross-talk between them.
async function makeSigningContext() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const importedPrivate = await importPKCS8(privateKey, 'RS256');
  const fullJwk = (await exportJWK(importedPrivate)) as unknown as Record<
    string,
    unknown
  >;
  delete fullJwk.d;
  delete fullJwk.p;
  delete fullJwk.q;
  delete fullJwk.dp;
  delete fullJwk.dq;
  delete fullJwk.qi;
  const kid = randomUUID();
  fullJwk.kid = kid;
  fullJwk.alg = 'RS256';
  fullJwk.use = 'sig';
  return { privateKey, publicKey, kid, jwk: fullJwk as unknown as JWK };
}

function deterministicSub(email: string): string {
  // Stable, UUID-shaped sub derived from email so identity-core's
  // tests get the same sub on every run.
  const hex = createHash('sha256').update(email).digest('hex').slice(0, 32);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

async function mintJwt(
  ctx: { kid: string; privateKey: string },
  sub: string,
  groups: string[],
  kind: 'staff' | 'buyer',
): Promise<string> {
  const key = await importPKCS8(ctx.privateKey, 'RS256');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    'cognito:groups': groups,
    'cognito:user_kind': kind,
    token_use: 'access',
  })
    .setProtectedHeader({ alg: 'RS256', kid: ctx.kid, typ: 'JWT' })
    .setIssuer('https://auth.turnstyle.local')
    .setAudience('turnstyle')
    .setSubject(sub)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .setJti(randomUUID())
    .sign(key);
}

function buildApp(
  ctx: Awaited<ReturnType<typeof makeSigningContext>>,
  state: MockState,
): Express {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.get('/readyz', (_req, res) => res.json({ ok: true }));

  app.get('/.well-known/jwks.json', (_req, res) => {
    res.json({ keys: [ctx.jwk] });
  });

  // ---- Public REST surface ----
  app.post('/v1/sessions', async (req, res) => {
    const { email, kind } = req.body ?? {};
    const sub = deterministicSub(String(email ?? 'unknown'));
    const accessToken = await mintJwt(ctx, sub, [], kind ?? 'buyer');
    res.json({
      accessToken,
      refreshToken: 'mock-refresh-' + randomUUID(),
      expiresIn: 3600,
      refreshExpiresIn: 60 * 60 * 24 * 30,
      tokenType: 'Bearer',
      sub,
    });
  });

  app.post('/v1/sessions/refresh', async (req, res) => {
    const accessToken = await mintJwt(
      ctx,
      deterministicSub('refresh'),
      [],
      'buyer',
    );
    res.json({
      accessToken,
      refreshToken: 'mock-refresh-' + randomUUID(),
      expiresIn: 3600,
      refreshExpiresIn: 60 * 60 * 24 * 30,
      tokenType: 'Bearer',
    });
  });

  app.delete('/v1/sessions', (_req, res) => {
    res.status(204).end();
  });

  app.post('/v1/passwords/reset', (_req, res) => {
    res.status(204).end();
  });

  // Legacy /auth/* surface — kept in sync with the real service so
  // any client that targets either shape works against the mock.
  app.post('/auth/sign-in', async (req, res) => {
    const { email, kind } = req.body ?? {};
    const sub = deterministicSub(String(email ?? 'unknown'));
    const accessToken = await mintJwt(ctx, sub, [], kind ?? 'buyer');
    res.json({
      access_token: accessToken,
      refresh_token: 'mock-refresh-' + randomUUID(),
      expires_in: 3600,
      refresh_expires_in: 60 * 60 * 24 * 30,
      token_type: 'Bearer',
    });
  });

  // ---- Internal admin surface ----
  // We do NOT verify the HMAC here — the point of the success mock
  // is to let the calling client exercise its OWN signing path. If
  // a caller wants to test "what if my HMAC is wrong" it should
  // point at the failure mock or at the real service.
  app.post('/_internal/admin/users', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sub = String(body.sub ?? deterministicSub(String(body.email ?? '')));
    const view = {
      sub,
      email: body.email ?? null,
      email_verified: body.email_verified ?? false,
      kind: body.kind ?? 'buyer',
      status: body.status ?? 'active',
      groups: body.groups ?? [],
    };
    if (state.users.has(sub)) {
      res.status(200).json(state.users.get(sub));
      return;
    }
    state.users.set(sub, view);
    res.status(201).json(view);
  });

  app.patch('/_internal/admin/users/:sub', (req, res) => {
    const sub = req.params.sub;
    const existing = state.users.get(sub) ?? { sub };
    const merged = { ...existing, ...req.body };
    state.users.set(sub, merged);
    res.status(200).json(merged);
  });

  app.post('/_internal/admin/users/:sub/password', (req, res) => {
    const sub = req.params.sub;
    res.status(200).json({ sub, status: 'active', groups: [] });
  });

  app.post('/_internal/admin/users/:sub/disable', (req, res) => {
    res.status(200).json({ sub: req.params.sub, status: 'disabled', groups: [] });
  });

  app.post('/_internal/admin/users/:sub/enable', (req, res) => {
    res.status(200).json({ sub: req.params.sub, status: 'active', groups: [] });
  });

  app.delete('/_internal/admin/users/:sub', (_req, res) => {
    res.status(204).end();
  });

  return app;
}

export async function startSuccessMock(): Promise<MockHandle> {
  const ctx = await makeSigningContext();
  const state: MockState = { users: new Map() };
  const app = buildApp(ctx, state);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    jwk: ctx.jwk,
    stop: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}
