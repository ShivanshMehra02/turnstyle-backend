import { Router } from 'express';
import sequelize from '@/db/sequelize';

const router = Router();

// Liveness: process is up. Cheap.
router.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Readiness: DB is reachable. Used by compose `healthcheck` stanzas and
// the cold-start smoke script's poll loop.
router.get('/readyz', async (_req, res) => {
  try {
    await sequelize.authenticate();
    res.status(200).json({ status: 'ready' });
  } catch (err) {
    res.status(503).json({ status: 'not_ready', error: (err as Error).message });
  }
});

export default router;
