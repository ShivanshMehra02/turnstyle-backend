// Legacy /auth/refresh route. Thin adapter over refreshCore in
// src/lib/auth-flow.ts; the camelCase /v1/sessions/refresh route
// shares the same core.
import { Router } from 'express';
import { z } from 'zod';
import { refreshCore } from '../../lib/auth-flow';
import { InvalidParameter } from '../../lib/errors';

const bodySchema = z.object({ refresh_token: z.string().min(1) });

const router = Router();

router.post('/auth/refresh', async (req, res, next) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid refresh body.');
    const result = await refreshCore(parsed.data.refresh_token);
    res.json({
      access_token: result.accessToken,
      refresh_token: result.refreshToken,
      expires_in: result.expiresIn,
      refresh_expires_in: result.refreshExpiresIn,
      token_type: 'Bearer',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
