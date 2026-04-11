// Express app factory. Wires the REST surface that the e2e suite and
// admin-ui consume. gRPC remains the primary service-to-service
// boundary (see src/grpc/) — this HTTP layer is a thin adapter over
// the same domain services.
//
// The surfaces here are intentionally narrow:
//   - /healthz, /readyz     (compose healthchecks, smoke loop)
//   - POST /v1/tenants      (bootstrap / platform-admin)
//   - GET  /v1/tenants      (staff-scoped list-my-tenants)
//   - POST /v1/tenants/:tenantId/staff  (staff invite)
//   - POST /v1/buyers       (public sign-up)
//   - GET  /v1/me           (who-am-I probe)
//   - GET  /v1/internal/admin/tenants  (admin-only, 403 probe)
//
// Every handler goes through the same Sequelize helpers the gRPC side
// uses, which means the RLS escape-hatch safeguards documented in
// docs/context/04-rls-and-roles.md apply uniformly.

import express, { type Express } from 'express';
import healthRouter from './routes/health';
import tenantsRouter from './routes/tenants';
import staffRouter from './routes/staff';
import buyersRouter from './routes/buyers';
import meRouter from './routes/me';
import reconcileRouter from './routes/reconcile';
import { errorMiddleware } from './middleware/error';
import { maybeAuth } from './middleware/auth';
import logger from '@/lib/logger';

export function buildHttpApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Request log — single line per request. Low-noise enough for the
  // smoke loop, high-enough signal to see what's hitting the surface.
  app.use((req, _res, next) => {
    logger.debug(
      { method: req.method, path: req.path, ip: req.ip },
      'http request',
    );
    next();
  });

  // Pre-parse any Authorization header for routes that care (some
  // handlers gate on presence without mandating validity). The strict
  // require* middleware still fires per-route.
  app.use(maybeAuth);

  app.use(healthRouter);
  app.use(tenantsRouter);
  app.use(staffRouter);
  app.use(buyersRouter);
  app.use(meRouter);
  app.use(reconcileRouter);

  app.use((req, res) => {
    res.status(404).json({ error: 'not found', path: req.path });
  });

  app.use(errorMiddleware);

  return app;
}

export default buildHttpApp;
