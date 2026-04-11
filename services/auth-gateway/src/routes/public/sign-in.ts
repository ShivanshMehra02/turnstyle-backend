// Legacy /auth/sign-in route. Returns Cognito-style snake_case body.
// The handler is now a thin adapter — all logic lives in
// src/lib/auth-flow.ts so the camelCase /v1/sessions route can share
// it without duplication.
import { Router } from 'express';
import { z } from 'zod';
import { signInCore } from '../../lib/auth-flow';
import { InvalidParameter } from '../../lib/errors';

const bodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  kind: z.enum(['staff', 'buyer']),
  device_label: z.string().max(255).optional(),
  user_agent: z.string().max(1024).optional(),
  ip: z.string().max(64).optional(),
});

const router = Router();

router.post('/auth/sign-in', async (req, res, next) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid sign-in body.');
    const result = await signInCore(parsed.data);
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
