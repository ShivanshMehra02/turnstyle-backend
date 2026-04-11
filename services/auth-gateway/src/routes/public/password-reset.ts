// Public password-reset surface. Two endpoints:
//
//   POST /auth/password/reset/request — always 204, never tells the
//     caller whether the email exists. If a row is found, mint a
//     token, persist the hash, hand the plaintext to the mailer.
//
//   POST /auth/password/reset/confirm — accept the plaintext token +
//     a new password. Look up by hash, check expiry + consumed_at,
//     write the new hash, revoke every existing session for the sub.
//
// Both endpoints intentionally collapse every failure mode (bad
// email, expired token, already-consumed token, malformed input that
// passes zod) into the same generic error. We do not enumerate.
import { Router } from 'express';
import { z } from 'zod';
import { InvalidParameter } from '../../lib/errors';
import { getMailer } from '../../lib/mailer';
import { hashPassword } from '../../lib/passwords';
import { mintResetToken } from '../../lib/reset-tokens';
import { sha256Hex } from '../../lib/tokens';
import PasswordResetToken from '../../models/password-reset-token.model';
import Session from '../../models/session.model';
import User from '../../models/user.model';

const requestBody = z.object({
  email: z.string().email(),
});

const confirmBody = z.object({
  reset_token: z.string().min(1),
  new_password: z.string().min(8),
});

const router = Router();

router.post('/auth/password/reset/request', async (req, res, next) => {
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

router.post('/auth/password/reset/confirm', async (req, res, next) => {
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
    // Collapse every failure into the same error so callers cannot
    // distinguish "wrong token" from "expired" from "already used".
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

    // Revoke every outstanding session — a password change must
    // invalidate other devices, that's the whole point of the flow.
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
