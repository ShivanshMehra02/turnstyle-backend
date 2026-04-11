import { Router, type Request, type Response } from 'express';

const router = Router();

// Both /health and /healthz exist on purpose. /healthz is the legacy
// path from the init pass; /health is what the compose healthcheck
// curls (added in the post-bootstrap pass). Same handler.
function ok(_req: Request, res: Response): void {
  res.json({ ok: true });
}
router.get('/health', ok);
router.get('/healthz', ok);

export default router;
