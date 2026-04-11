// DELETE /v1/sessions — sign out the current refresh token.
// Idempotent: 204 whether the row exists or not.
import { Router } from 'express';
import { z } from 'zod';
import { signOutCore } from '../../../lib/auth-flow';
import { InvalidParameter } from '../../../lib/errors';

const bodySchema = z.object({ refreshToken: z.string().min(1) });

const router = Router();

router.delete('/v1/sessions', async (req, res, next) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid sign-out body.');
    await signOutCore(parsed.data.refreshToken);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
