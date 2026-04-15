// Tenant REST routes.
//
// Surfaces:
//   POST /v1/tenants                     — platform-admin or bootstrap
//                                          bootstrap: tenant create by pre-
//                                          specified uuid for cold-start /
//                                          e2e assertions. Thin wrapper
//                                          over tenantSvc.createTenant.
//   GET  /v1/tenants                     — staff caller: tenants the user
//                                          has live memberships in. Buyers
//                                          get 403.
//   GET  /v1/internal/admin/tenants      — platform-admin only. Rejects
//                                          buyer JWTs with 403 (the auth-
//                                          seam-buyer e2e test asserts
//                                          [401, 403].contains(status)).
//
// Slug generation: the bootstrap payload is `{ tenantId, name }`. We
// derive a url-safe slug from the name on the fly because the e2e
// fixtures don't supply one. Collisions fall back to `slug-<short-id>`.

import { Router } from 'express';
import * as tenantSvc from '@/services/tenant.service';
import * as userSvc from '@/services/user.service';
import * as q from '@/db/queries/tenant.queries';
import { withOwnerTxn } from '@/db/session';
import { requireAdmin, requireAdminOrBootstrap, requireStaff } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';
import { buildCtx } from '../lib/request-context';
import type { RequestContext } from '@/db/session';
import { notFound } from '@/lib/errors';

const router = Router();

function slugify(input: string, fallback: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || fallback;
}

router.post(
  '/v1/tenants',
  requireAdminOrBootstrap,
  asyncHandler(async (req, res) => {
    const { tenantId, name, slug, owner_email, owner_display_name } = req.body ?? {};
    const ctx = buildCtx(req, { mutating: true });
    const result = await tenantSvc.createTenant(ctx, {
      id: typeof tenantId === 'string' ? tenantId : undefined,
      display_name: String(name ?? ''),
      slug: typeof slug === 'string' && slug ? slug : slugify(String(name ?? ''), String(tenantId ?? 'tenant')),
    });

    // Provision an admin owner for the new tenant when owner_email is supplied.
    // The owner is created with force_password_reset credentials — they set their
    // own password via the forgot-password flow. This matches the organizer
    // self-registration path minus the caller-chosen-password step.
    let ownerUserId: string | null = null;
    if (typeof owner_email === 'string' && owner_email) {
      const ownerCtx: RequestContext = {
        ...ctx,
        tenant_id: result.tenant.tenant_id,
        idempotency_key: `admin-tenant-owner:${result.tenant.tenant_id}:${owner_email}`,
      };
      const { user } = await userSvc.createUser(ownerCtx, {
        email: owner_email,
        display_name:
          typeof owner_display_name === 'string' && owner_display_name
            ? owner_display_name
            : (owner_email.split('@')[0] ?? owner_email),
        role: 'admin',
      });
      ownerUserId = user.user_id;
    }

    res.status(result.replayed ? 200 : 201).json({
      ...result.tenant,
      owner_user_id: ownerUserId,
    });
  }),
);

router.get(
  '/v1/tenants',
  requireStaff,
  asyncHandler(async (req, res) => {
    const tenants = await tenantSvc.listTenantsForUser(req.auth!.sub);
    // Shape: the e2e rls-isolation test reads `tenants[].id`, not
    // tenant_id. We expose both to stay flexible.
    res.json({
      data: tenants.map((t) => ({ ...t, id: t.tenant_id })),
      pagination: { next_cursor: null },
    });
  }),
);

// Platform-admin-only internal endpoint. Exists primarily to give the
// auth-seam-buyer e2e test a known-forbidden URL to probe with a buyer
// bearer. The real admin dashboard would wire this properly.
router.get(
  '/v1/internal/admin/tenants',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const ctx = buildCtx(req);
    const result = await tenantSvc.listTenantsModifiedSince(ctx, {
      since: new Date(0),
      page_size: 100,
    });
    res.json({ data: result.tenants, pagination: { next_cursor: null } });
  }),
);

router.patch(
  '/v1/internal/admin/tenants/:tenantId/status',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { tenantId } = req.params;
    const { status } = req.body ?? {};
    if (!status) {
      res.status(400).json({ error: 'status required' });
      return;
    }
    const tenant = await withOwnerTxn(async (txn) => {
      const current = await q.findTenantById(tenantId, txn);
      if (!current) throw notFound('tenant', tenantId);
      const [, rows] = await q.updateTenantWithVersion(
        tenantId,
        Number(current.version),
        { status },
        txn,
      );
      return rows[0] ?? current;
    });
    res.json({
      tenant_id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      version: Number(tenant.version),
      created_at: (tenant.get('createdAt') as Date).toISOString(),
      updated_at: (tenant.get('updatedAt') as Date).toISOString(),
    });
  }),
);

export default router;
