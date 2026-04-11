// POST /v1/sessions/refresh — REST-style refresh. Body:
// {refreshToken}. Response shape mirrors POST /v1/sessions.
import { Router } from 'express';
import { z } from 'zod';
import { refreshCore } from '../../../lib/auth-flow';
import { InvalidParameter } from '../../../lib/errors';

const bodySchema = z.object({ refreshToken: z.string().min(1) });

const router = Router();

router.post('/v1/sessions/refresh', async (req, res, next) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid refresh body.');
    const result = await refreshCore(parsed.data.refreshToken);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
