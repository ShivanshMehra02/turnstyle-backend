// POST /v1/sessions — REST-style sign-in. Body: {kind, email,
// password}. Response: {accessToken, refreshToken, expiresIn,
// refreshExpiresIn, tokenType}. Same core as the legacy
// /auth/sign-in route; only the wire shape differs.
import { Router } from 'express';
import { z } from 'zod';
import { signInCore } from '../../../lib/auth-flow';
import { InvalidParameter } from '../../../lib/errors';

const bodySchema = z.object({
  kind: z.enum(['staff', 'buyer']),
  email: z.string().email(),
  password: z.string().min(1),
  deviceLabel: z.string().max(255).optional(),
  userAgent: z.string().max(1024).optional(),
});

const router = Router();

router.post('/v1/sessions', async (req, res, next) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid session body.');
    const body = parsed.data;
    const result = await signInCore({
      email: body.email,
      password: body.password,
      kind: body.kind,
      device_label: body.deviceLabel,
      user_agent: body.userAgent,
      ip: req.ip,
    });
    res.json({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: result.expiresIn,
      refreshExpiresIn: result.refreshExpiresIn,
      tokenType: result.tokenType,
      sub: result.sub,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
