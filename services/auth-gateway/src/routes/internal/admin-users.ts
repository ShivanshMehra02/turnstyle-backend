// Internal admin REST surface. Mounted at /_internal/admin and
// authenticated by the requireHmac middleware. Every endpoint here is
// idempotent and returns the current resource state on success.
//
// Identity-core is the only intended caller. The HMAC scheme + 60s
// skew window is the contract — see src/middlewares/hmac.ts.
//
// Password hashing happens HERE, not in identity-core. Plaintext
// arrives over the HMAC-signed channel, gets hashed with argon2id,
// and the plaintext is never logged. Reasoning lives in
// docs/context/05-auth-identity-seam.md.
import { Router } from 'express';
import { UniqueConstraintError } from 'sequelize';
import { z } from 'zod';
import {
  IdempotencyConflict,
  InvalidParameter,
} from '../../lib/errors';
import { hashPassword, verifyPassword } from '../../lib/passwords';
import Session from '../../models/session.model';
import User from '../../models/user.model';

const router = Router();

const createSchema = z.object({
  sub: z.string().uuid(),
  email: z.string().email(),
  password: z.string().min(8),
  kind: z.enum(['staff', 'buyer']),
  status: z
    .enum(['active', 'disabled', 'force_password_reset'])
    .default('active'),
  groups: z.array(z.string()).default([]),
  email_verified: z.boolean().default(false),
});

function publicView(user: User) {
  return {
    sub: user.sub,
    email: user.email,
    email_verified: user.email_verified,
    kind: user.kind,
    status: user.status,
    groups: user.groups ?? [],
  };
}

async function findMatchingUser(body: z.infer<typeof createSchema>) {
  const existing = await User.findByPk(body.sub);
  if (!existing) return null;

  // Idempotency check: every supplied non-secret field must match
  // and the supplied password must verify against the stored hash.
  const sameShape =
    existing.email === body.email &&
    existing.kind === body.kind &&
    existing.status === body.status &&
    existing.email_verified === body.email_verified &&
    JSON.stringify(existing.groups ?? []) === JSON.stringify(body.groups);
  const samePassword = await verifyPassword(
    existing.password_hash,
    body.password,
  );
  if (!sameShape || !samePassword) {
    throw IdempotencyConflict(
      'User with this sub exists with different attributes.',
    );
  }
  return existing;
}

router.post('/users', async (req, res, next) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid create-user body.');
    const body = parsed.data;

    const existing = await findMatchingUser(body);
    if (existing) {
      res.status(200).json(publicView(existing));
      return;
    }

    const password_hash = await hashPassword(body.password);
    let created: User;
    try {
      created = await User.create({
        sub: body.sub,
        email: body.email,
        email_verified: body.email_verified,
        password_hash,
        kind: body.kind,
        status: body.status,
        groups: body.groups,
      });
    } catch (err) {
      if (err instanceof UniqueConstraintError) {
        const replay = await findMatchingUser(body);
        if (replay) {
          res.status(200).json(publicView(replay));
          return;
        }
      }
      throw err;
    }
    res.status(201).json(publicView(created));
  } catch (err) {
    next(err);
  }
});

const patchSchema = z.object({
  status: z.enum(['active', 'disabled', 'force_password_reset']).optional(),
  groups: z.array(z.string()).optional(),
  email_verified: z.boolean().optional(),
  kind: z.enum(['staff', 'buyer']).optional(),
  email: z.string().email().optional(),
});

router.patch('/users/:sub', async (req, res, next) => {
  try {
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid patch body.');
    const user = await User.findByPk(req.params.sub);
    if (!user) throw InvalidParameter('User not found.');
    await user.update(parsed.data);
    res.json(publicView(user));
  } catch (err) {
    next(err);
  }
});

const passwordSchema = z.object({ password: z.string().min(8) });

router.post('/users/:sub/password', async (req, res, next) => {
  try {
    const parsed = passwordSchema.safeParse(req.body);
    if (!parsed.success) throw InvalidParameter('Invalid password body.');
    const user = await User.findByPk(req.params.sub);
    if (!user) throw InvalidParameter('User not found.');
    const password_hash = await hashPassword(parsed.data.password);
    const update: Partial<User> = {
      password_hash,
      failed_attempts: 0,
      locked_until: null as never,
    };
    if (user.status === 'force_password_reset') update.status = 'active';
    await user.update(update);
    // Admin password reset invalidates every existing session.
    await Session.update(
      { revoked_at: new Date() },
      { where: { user_sub: user.sub, revoked_at: null as never } },
    );
    res.json(publicView(user));
  } catch (err) {
    next(err);
  }
});

router.post('/users/:sub/disable', async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.sub);
    if (!user) throw InvalidParameter('User not found.');
    await user.update({ status: 'disabled' });
    await Session.update(
      { revoked_at: new Date() },
      { where: { user_sub: user.sub, revoked_at: null as never } },
    );
    res.json(publicView(user));
  } catch (err) {
    next(err);
  }
});

router.post('/users/:sub/enable', async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.sub);
    if (!user) throw InvalidParameter('User not found.');
    await user.update({ status: 'active' });
    res.json(publicView(user));
  } catch (err) {
    next(err);
  }
});

router.delete('/users/:sub', async (req, res, next) => {
  try {
    // Idempotent: missing-then-deleted is the goal state. Sessions
    // cascade via the FK.
    await User.destroy({ where: { sub: req.params.sub } });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
