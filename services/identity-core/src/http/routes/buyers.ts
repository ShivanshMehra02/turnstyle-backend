// Buyer sign-up REST route.
//
//   POST /v1/buyers   — public: creates a buyer row and provisions the
//                       auth-gateway credential with `kind=buyer`. The
//                       caller picks the password at sign-up time, so
//                       the credential is activated immediately (no
//                       reset flow required).
//
// Buyers have no tenant scope — this runs under the owner pool. Rate
// limiting is deliberately minimal: the auth-gateway is the sharp edge,
// and it already rate-limits /v1/sessions. Identity-core's /v1/buyers
// is the second gate and cheap to over-limit with an in-memory counter.

import { Router } from 'express';
import { Buyer } from '@/models';
import * as buyerSvc from '@/services/buyer.service';
import { requireUser } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';
import { buildCtx } from '../lib/request-context';
import { invalidArgument, notFound } from '@/lib/errors';

const router = Router();

router.post(
  '/v1/buyers',
  asyncHandler(async (req, res) => {
    const { email, password, display_name } = req.body ?? {};
    if (!email) throw invalidArgument('email required', 'email');
    if (!password) throw invalidArgument('password required', 'password');

    const ctx = buildCtx(req);
    // Sign-up idempotency key is derived from the email: the second
    // POST with the same email is a replay, not a duplicate. This
    // matches the upsertBuyer semantics in buyer.service.
    ctx.idempotency_key =
      req.header('idempotency-key') ||
      req.header('x-idempotency-key') ||
      `signup-buyer:${email}`;

    const { buyer, replayed } = await buyerSvc.upsertBuyer(ctx, {
      email: String(email),
      display_name: String(display_name ?? ''),
      password: String(password),
    });

    res.status(replayed ? 200 : 201).json({
      buyerId: buyer.buyer_id,
      email: buyer.email,
      replayed,
    });
  }),
);

router.get(
  '/v1/buyers/:buyerId',
  requireUser,
  asyncHandler(async (req, res) => {
    const buyer = await Buyer.findByPk(req.params.buyerId);
    if (!buyer) throw notFound('buyer', req.params.buyerId);
    res.json({
      buyer_id: buyer.id,
      email: buyer.email,
      display_name: buyer.display_name ?? '',
      version: Number(buyer.version),
      created_at: (buyer.get('createdAt') as Date).toISOString(),
    });
  }),
);

export default router;
