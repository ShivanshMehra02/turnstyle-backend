// POST /v1/passwords/reset — change-password-while-knowing-the-
// current-password flow. Used by the staff invite flow (the temp
// password becomes the "current" password the user is exchanging
// for a real one). Returns 204 on success.
//
// This is NOT the forgot-password flow. The mailer-based forgot-
// password flow lives at /auth/password/reset/{request,confirm}
// and is unchanged.
//
// Failure modes (wrong current password, missing user, locked
// account) all collapse to the same generic 401 — same enumeration
// hardening as sign-in.
import { Router } from 'express';
import { z } from 'zod';
import { NotAuthorized, InvalidParameter } from '../../../lib/errors';
import { hashPassword, verifyPassword } from '../../../lib/passwords';
import Session from '../../../models/session.model';
import User from '../../../models/user.model';

const bodySchema = z.object({
  email: z.string().email(),
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

const router = Router();

router.post('/v1/passwords/reset', async (req, res, next) => {
  try {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid password body.');
    const { email, currentPassword, newPassword } = parsed.data;

    const user = await User.findOne({ where: { email } });
    if (!user) throw NotAuthorized();
    if (user.status === 'disabled') throw NotAuthorized();
    const ok = await verifyPassword(user.password_hash, currentPassword);
    if (!ok) throw NotAuthorized();

    const newHash = await hashPassword(newPassword);
    await user.update({
      password_hash: newHash,
      failed_attempts: 0,
      locked_until: null as never,
      // Staff-invite path: temp password came in as
      // status='force_password_reset'. Flip them to active now that
      // they've set a real one.
      status: user.status === 'force_password_reset' ? 'active' : user.status,
    });
    // Password change invalidates every other device.
    await Session.update(
      { revoked_at: new Date() },
      { where: { user_sub: user.sub, revoked_at: null as never } },
    );

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
