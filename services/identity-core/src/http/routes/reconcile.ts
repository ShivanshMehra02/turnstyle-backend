// POST /v1/internal/reconcile/auth-provisioning
// Triggers the reconciler tick on demand. Used by the e2e
// provisioning-failure-recovery scenario so the test doesn't wait for
// the hourly cron interval.

import { Router } from 'express';
import { reconcileTick } from '@/workers/reconciler';
import { requireAdmin } from '../middleware/auth';

const router = Router();

router.post(
  '/v1/internal/reconcile/auth-provisioning',
  requireAdmin,
  async (_req, res, next) => {
    try {
      const result = await reconcileTick();
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
