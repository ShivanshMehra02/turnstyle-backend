// Express app factory. Lives separately from src/index.ts so the
// supertest API tests can import the app without booting a server.
//
// CRITICAL: the JSON body parser must capture the raw bytes for the
// HMAC middleware (src/middlewares/hmac.ts). Do NOT replace this with
// a plain `express.json()` call. Getting raw-body capture wrong is
// the #1 way HMAC verification silently never matches.
import express from 'express';
import type { Request } from 'express';
import cors from 'cors';
import { apiReference } from '@scalar/express-api-reference';
import { errorHandler, notFoundHandler } from './middlewares/errors';
import { rateLimit } from './middlewares/rate-limit';
import internalRoutes from './routes/internal';
import publicRoutes from './routes/public';
import { buildOpenApiSpec } from './openapi/spec';
import env from './config/env';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export function buildApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = Buffer.from(buf);
      },
    }),
  );

  app.use(cors({
    origin: env.CORS_ORIGIN.split(','),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Tenant-Id', 'X-Request-Id', 'Idempotency-Key', 'Accept'],
    exposedHeaders: ['X-Request-Id'],
    credentials: true,
    maxAge: 86400,
  }));

  // OpenAPI docs — unauthenticated, before rate-limit middleware.
  app.get('/openapi.json', (_req, res) => res.json(buildOpenApiSpec()));
  app.use(
    '/docs',
    apiReference({ spec: { url: '/openapi.json' }, pageTitle: 'Auth Gateway API Reference' }),
  );

  // Defence-in-depth in front of the credential-guessing endpoints.
  // The lockout counter on users.failed_attempts is the real defence;
  // this just blunts the brute-force fan-out.
  app.use(
    '/auth/sign-in',
    rateLimit({ key: 'sign-in', windowMs: 60_000, max: 10 }),
  );
  app.use(
    '/auth/password/reset/request',
    rateLimit({ key: 'reset-request', windowMs: 60_000, max: 5 }),
  );

  app.use(publicRoutes);
  app.use('/_internal', internalRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
