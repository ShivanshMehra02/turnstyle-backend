import { Router, type Request, type Response } from 'express';
import sequelize from '../../db/sequelize';

const router = Router();

// Liveness endpoints. Keep both paths: /healthz is the legacy alias
// from the init pass, /health is the stable public path. They do NOT
// touch the DB so callers can distinguish "process is alive" from
// "dependencies are ready".
function ok(_req: Request, res: Response): void {
  res.json({ ok: true });
}

async function ready(_req: Request, res: Response): Promise<void> {
  try {
    await sequelize.authenticate();
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
}

router.get('/health', ok);
router.get('/healthz', ok);
router.get('/readyz', ready);

export default router;
