// POST /v1/passwords/reset-confirm — forgot-password flow, step 2.
//
// Accepts the plaintext reset token + a new password. Looks up by hash,
// checks expiry + consumed_at, writes the new password hash, and revokes
// every existing session for the user.
//
// All failure modes collapse into a single generic error to prevent
// enumeration (same hardening as the legacy /auth/password/reset/confirm).
//
// This is the v1 alias for the legacy /auth/password/reset/confirm route.
import { Router } from 'express';
import { z } from 'zod';
import { InvalidParameter } from '../../../lib/errors';
import { hashPassword } from '../../../lib/passwords';
import { sha256Hex } from '../../../lib/tokens';
import PasswordResetToken from '../../../models/password-reset-token.model';
import Session from '../../../models/session.model';
import User from '../../../models/user.model';

const confirmBody = z.object({
  reset_token: z.string().min(1),
  new_password: z.string().min(8),
});

const router = Router();

router.post('/v1/passwords/reset-confirm', async (req, res, next) => {
  try {
    const parsed = confirmBody.safeParse(req.body);
    if (!parsed.success) {
      throw InvalidParameter('Invalid reset confirmation body.');
    }
    const { reset_token, new_password } = parsed.data;
    const hash = sha256Hex(reset_token);

    const row = await PasswordResetToken.findOne({
      where: { token_hash: hash },
    });
    if (!row || row.consumed_at || row.expires_at <= new Date()) {
      throw InvalidParameter('Invalid or expired reset token.');
    }

    const user = await User.findOne({ where: { sub: row.user_sub } });
    if (!user) throw InvalidParameter('Invalid or expired reset token.');

    const newHash = await hashPassword(new_password);
    await user.update({
      password_hash: newHash,
      failed_attempts: 0,
      locked_until: null as never,
      status: user.status === 'force_password_reset' ? 'active' : user.status,
    });
    await row.update({ consumed_at: new Date() });

    // Password change invalidates every other device.
    await Session.update(
      { revoked_at: new Date() },
      { where: { user_sub: user.sub, revoked_at: null as never } },
    );

    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
