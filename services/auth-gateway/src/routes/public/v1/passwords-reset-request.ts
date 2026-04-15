// POST /v1/passwords/reset-request — forgot-password flow, step 1.
//
// Always returns 204 regardless of whether the email exists (enumeration
// hardening). If a matching user is found, mints a reset token and hands
// the plaintext to the mailer.
//
// This is the v1 alias for the legacy /auth/password/reset/request route.
import { Router } from 'express';
import { z } from 'zod';
import { getMailer } from '../../../lib/mailer';
import { mintResetToken } from '../../../lib/reset-tokens';
import PasswordResetToken from '../../../models/password-reset-token.model';
import User from '../../../models/user.model';

const requestBody = z.object({ email: z.string().email() });

const router = Router();

router.post('/v1/passwords/reset-request', async (req, res, next) => {
  try {
    const parsed = requestBody.safeParse(req.body);
    if (!parsed.success) {
      // Even invalid bodies should not enumerate. Treat as success.
      res.status(204).send();
      return;
    }
    const user = await User.findOne({ where: { email: parsed.data.email } });
    if (user) {
      const token = mintResetToken();
      await PasswordResetToken.create({
        user_sub: user.sub,
        token_hash: token.hash,
        expires_at: token.expiresAt,
      });
      await getMailer().sendPasswordReset({
        email: user.email,
        token: token.plaintext,
      });
    }
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
