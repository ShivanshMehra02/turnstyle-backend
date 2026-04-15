// Failure-path HTTP mock for auth-gateway. Same wire surface as the
// success mock but every interesting endpoint returns the error
// shape callers must handle:
//
//   POST /v1/sessions             -> 401 NotAuthorizedException
//   POST /v1/sessions/refresh     -> 401 NotAuthorizedException
//   POST /v1/passwords/reset      -> 401 NotAuthorizedException
//   POST /_internal/admin/users   -> 503 (drives identity-core's
//                                    provisioning_status='failed' path)
//                                  -> 409 IdempotencyConflict in
//                                    `adminMode: '409'` mode
//   PATCH/POST /_internal/admin/users/:sub/* -> 503
//   DELETE /_internal/admin/users/:sub       -> 503
//   GET /health|/healthz|/readyz -> 200 (the failure is at the app
//                                    layer, not the transport)
//
// Health is intentionally green: a failure mock that 5xx's its
// healthcheck would just look like a dead container instead of a
// service that's misbehaving on real traffic.
import express, { type Express } from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

export type FailureAdminMode = '503' | '409';

export interface FailureMockOptions {
  adminMode?: FailureAdminMode;
}

export interface MockHandle {
  port: number;
  url: string;
  stop: () => Promise<void>;
}

function notAuthorized(res: express.Response): void {
  res
    .status(401)
    .json({ __type: 'NotAuthorizedException', message: 'Incorrect username or password.' });
}

function unavailable(res: express.Response): void {
  res
    .status(503)
    .json({ __type: 'InternalErrorException', message: 'Upstream unavailable.' });
}

function idempotencyConflict(res: express.Response): void {
  res
    .status(409)
    .json({ __type: 'IdempotencyConflict', message: 'User exists with different attributes.' });
}

function buildApp(opts: Required<FailureMockOptions>): Express {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.get('/readyz', (_req, res) => res.json({ ok: true }));

  // JWKS still publishes — services calling it should not get an
  // empty key set just because the auth surface is broken.
  app.get('/.well-known/jwks.json', (_req, res) => {
    res.json({ keys: [] });
  });

  app.post('/v1/sessions', (_req, res) => notAuthorized(res));
  app.post('/v1/sessions/refresh', (_req, res) => notAuthorized(res));
  app.delete('/v1/sessions', (_req, res) => res.status(204).end());
  app.post('/v1/passwords/reset', (_req, res) => notAuthorized(res));

  // Legacy /auth/* mirror.
  app.post('/auth/sign-in', (_req, res) => notAuthorized(res));
  app.post('/auth/refresh', (_req, res) => notAuthorized(res));
  app.post('/auth/sign-out', (_req, res) => res.status(204).end());

  app.post('/_internal/admin/users', (_req, res) => {
    if (opts.adminMode === '409') {
      idempotencyConflict(res);
      return;
    }
    unavailable(res);
  });
  app.patch('/_internal/admin/users/:sub', (_req, res) => unavailable(res));
  app.post('/_internal/admin/users/:sub/password', (_req, res) => unavailable(res));
  app.post('/_internal/admin/users/:sub/disable', (_req, res) => unavailable(res));
  app.post('/_internal/admin/users/:sub/enable', (_req, res) => unavailable(res));
  app.delete('/_internal/admin/users/:sub', (_req, res) => unavailable(res));

  return app;
}

export async function startFailureMock(
  options: FailureMockOptions = {},
): Promise<MockHandle> {
  const opts: Required<FailureMockOptions> = {
    adminMode: options.adminMode ?? '503',
  };
  const app = buildApp(opts);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}
