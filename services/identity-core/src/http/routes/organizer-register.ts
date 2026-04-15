// Organizer self-service sign-up REST route.
//
//   POST /v1/organizers/register  — public: creates a tenant + admin staff
//                                   user in one shot. The caller picks their
//                                   password at sign-up time, so sign-in
//                                   works immediately after registration.

import { Router } from 'express';
import * as organizerSvc from '@/services/organizer.service';
import { asyncHandler } from '../middleware/error';
import { buildCtx } from '../lib/request-context';
import { invalidArgument } from '@/lib/errors';

const router = Router();

router.post(
  '/v1/organizers/register',
  asyncHandler(async (req, res) => {
    const { email, password, display_name, org_name } = req.body ?? {};
    if (!email) throw invalidArgument('email required', 'email');
    if (!password) throw invalidArgument('password required', 'password');
    if (!org_name) throw invalidArgument('org_name required', 'org_name');

    // Public endpoint — no auth on req. Build a context with idempotency
    // derived from the email so retries are safe.
    const ctx = buildCtx(req);
    ctx.idempotency_key =
      req.header('idempotency-key') ||
      req.header('x-idempotency-key') ||
      `organizer-register:${email}`;

    const result = await organizerSvc.registerOrganizer(ctx, {
      email: String(email),
      password: String(password),
      display_name: display_name ? String(display_name) : undefined,
      org_name: String(org_name),
    });

    res.status(result.replayed ? 200 : 201).json({
      tenantId: result.tenantId,
      userId: result.userId,
      email: result.email,
      replayed: result.replayed,
    });
  }),
);

export default router;
