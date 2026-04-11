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
import { requireAdmin, requireAdminOrBootstrap, requireStaff } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';
import { buildCtx } from '../lib/request-context';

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
    const { tenantId, name, slug } = req.body ?? {};
    const ctx = buildCtx(req, { mutating: true });
    const result = await tenantSvc.createTenant(ctx, {
      id: typeof tenantId === 'string' ? tenantId : undefined,
      display_name: String(name ?? ''),
      slug: typeof slug === 'string' && slug ? slug : slugify(String(name ?? ''), String(tenantId ?? 'tenant')),
    });
    res.status(result.replayed ? 200 : 201).json({
      tenant: result.tenant,
      replayed: result.replayed,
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
      tenants: tenants.map((t) => ({ ...t, id: t.tenant_id })),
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
    res.json({ tenants: result.tenants });
  }),
);

export default router;
