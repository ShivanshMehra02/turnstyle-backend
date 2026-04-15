// "Who am I?" — the canonical callsite for admin-ui's user-menu, and
// the cheap probe the e2e auth-seam tests use to confirm a staff token
// is acceptable on the identity-core REST surface.
//
//   GET /v1/me    — any verified staff/buyer JWT: resolves the caller
//                   via auth_id (== JWT sub) and returns the stored
//                   profile plus live memberships.
//
// Buyer tokens resolve against the buyers table; staff tokens resolve
// against users + memberships. The 'kind' claim on the JWT gates which
// table we touch — if it's missing we fall back to "try users first,
// then buyers" rather than blow up.

import { Router } from 'express';
import { User, Buyer, Membership, Tenant } from '@/models';
import { Op } from 'sequelize';
import { withOwnerTxn } from '@/db/session';
import { requireUser } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';

const router = Router();

router.get(
  '/v1/me',
  requireUser,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;

    // Dev-admin stub has no backing row. Echo a synthetic response
    // so scripted admin bootstraps still get a 200.
    if (auth.isDevAdmin) {
      res.json({
        user: {
          user_id: 'dev-admin',
          email: 'dev-admin@turnstyle.local',
          display_name: 'Dev Admin',
          kind: 'staff',
          groups: auth.groups,
        },
        memberships: [],
      });
      return;
    }

    const result = await withOwnerTxn(async (txn) => {
      // Staff lookup first unless the JWT is explicitly a buyer. A
      // single auth-gateway sub can only belong to one side of the
      // seam (staff XOR buyer), so this is unambiguous.
      if (auth.kind !== 'buyer') {
        const user = await User.findOne({
          where: { auth_id: auth.sub },
          transaction: txn,
        });
        if (user) {
          const memberships = await Membership.findAll({
            where: { user_id: user.id, revoked_at: { [Op.is]: null } as any },
            include: [{ model: Tenant, required: true }],
            transaction: txn,
          });
          return {
            kind: 'staff' as const,
            row: user,
            memberships: memberships.map((m) => ({
              tenant_id: m.tenant_id,
              tenant_name: m.tenant?.name ?? '',
              role: m.role,
            })),
          };
        }
      }
      const buyer = await Buyer.findOne({
        where: { auth_id: auth.sub },
        transaction: txn,
      });
      if (buyer) {
        return { kind: 'buyer' as const, row: buyer, memberships: [] };
      }
      return null;
    });

    if (!result) {
      res.status(404).json({ error: 'user not found for this token' });
      return;
    }

    if (result.kind === 'staff') {
      const u = result.row as InstanceType<typeof User>;
      res.json({
        user: {
          user_id: u.id,
          email: u.email,
          display_name: u.name,
          kind: 'staff' as const,
          role: u.role,
          groups: auth.groups,
        },
        memberships: result.memberships,
      });
      return;
    }

    const b = result.row as InstanceType<typeof Buyer>;
    res.json({
      user: {
        user_id: b.id,
        email: b.email,
        display_name: b.display_name ?? '',
        kind: 'buyer' as const,
        groups: auth.groups,
      },
      memberships: [],
    });
  }),
);

router.patch(
  '/v1/me',
  requireUser,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { display_name } = req.body ?? {};

    // Dev-admin stub — nothing to update.
    if (auth.isDevAdmin) {
      res.json({
        user: {
          user_id: 'dev-admin',
          email: 'dev-admin@turnstyle.local',
          display_name: display_name ?? 'Dev Admin',
          kind: 'staff',
          groups: auth.groups,
        },
        memberships: [],
      });
      return;
    }

    const result = await withOwnerTxn(async (txn) => {
      if (auth.kind !== 'buyer') {
        const user = await User.findOne({
          where: { auth_id: auth.sub },
          transaction: txn,
        });
        if (user) {
          if (display_name !== undefined) {
            await user.update({ name: String(display_name) }, { transaction: txn });
          }
          const memberships = await Membership.findAll({
            where: { user_id: user.id, revoked_at: { [Op.is]: null } as any },
            include: [{ model: Tenant, required: true }],
            transaction: txn,
          });
          return {
            kind: 'staff' as const,
            row: user,
            memberships: memberships.map((m) => ({
              tenant_id: m.tenant_id,
              tenant_name: m.tenant?.name ?? '',
              role: m.role,
            })),
          };
        }
      }
      const buyer = await Buyer.findOne({
        where: { auth_id: auth.sub },
        transaction: txn,
      });
      if (buyer) {
        if (display_name !== undefined) {
          await buyer.update({ display_name: String(display_name) }, { transaction: txn });
        }
        return { kind: 'buyer' as const, row: buyer, memberships: [] };
      }
      return null;
    });

    if (!result) {
      res.status(404).json({ error: 'user not found for this token' });
      return;
    }

    if (result.kind === 'staff') {
      const u = result.row as InstanceType<typeof User>;
      res.json({
        user: {
          user_id: u.id,
          email: u.email,
          display_name: u.name,
          kind: 'staff' as const,
          role: u.role,
          groups: auth.groups,
        },
        memberships: result.memberships,
      });
      return;
    }

    const b = result.row as InstanceType<typeof Buyer>;
    res.json({
      user: {
        user_id: b.id,
        email: b.email,
        display_name: b.display_name ?? '',
        kind: 'buyer' as const,
        groups: auth.groups,
      },
      memberships: [],
    });
  }),
);

export default router;
