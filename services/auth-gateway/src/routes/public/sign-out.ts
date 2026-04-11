// Legacy /auth/sign-out. Thin adapter over signOutCore. Idempotent:
// missing or already-revoked sessions still return 204.
import { Router } from 'express';
import { z } from 'zod';
import { signOutCore } from '../../lib/auth-flow';
import { InvalidParameter } from '../../lib/errors';

const bodySchema = z.object({ refresh_token: z.string().min(1) });

const router = Router();

router.post('/auth/sign-out', async (req, res, next) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid sign-out body.');
    await signOutCore(parsed.data.refresh_token);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
