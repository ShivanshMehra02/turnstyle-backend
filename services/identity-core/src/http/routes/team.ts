// Team management REST routes.
//
// Surfaces:
//   GET    /v1/tenants/:tenantId/members                   — list members
//   POST   /v1/tenants/:tenantId/invite                    — invite staff
//   PUT    /v1/tenants/:tenantId/members/:membershipId/roles — update roles
//   DELETE /v1/tenants/:tenantId/members/:membershipId     — remove member

import { Router } from "express";
import { requireStaff, requireTenantAdmin } from "../middleware/auth";
import { asyncHandler } from "../middleware/error";
import { buildCtx } from "../lib/request-context";
import * as membershipSvc from "@/services/membership.service";
import * as userSvc from "@/services/user.service";
import { invalidArgument } from "@/lib/errors";

const router = Router();

router.get(
  "/v1/tenants/:tenantId/members",
  requireStaff,
  asyncHandler(async (req, res) => {
    const members = await membershipSvc.listMembershipsForTenant(
      req.params.tenantId,
    );
    res.json({ data: members });
  }),
);

router.post(
  "/v1/tenants/:tenantId/invite",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.params.tenantId;
    if (!tenantId) throw invalidArgument("tenantId required", "tenantId");
    const body = req.body ?? {};
    if (!body.email) throw invalidArgument("email required", "email");

    const ctx = buildCtx(req, { tenantId, mutating: true });

    // Step 1: Create user + membership via the existing user service.
    const { user, temp_password, replayed } = await userSvc.createUser(ctx, {
      email: String(body.email),
      display_name: String(body.display_name ?? body.email),
      role: normalizeRole(body.roles?.[0]),
    });

    // Step 2: Enqueue sync (user service already syncs membership).
    res.status(replayed ? 200 : 201).json({
      membership_id: user.user_id,
      user: {
        user_id: user.user_id,
        email: user.email,
        display_name: user.display_name,
      },
      roles: body.roles ?? ["agent"],
      version: user.version,
      created_at: user.created_at,
    });
  }),
);

router.put(
  "/v1/tenants/:tenantId/members/:membershipId/roles",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.params.tenantId;
    const ctx = buildCtx(req, { tenantId, mutating: true });
    const body = req.body ?? {};

    const { membership } = await membershipSvc.updateMembershipRoles(ctx, {
      membership_id: req.params.membershipId,
      roles: body.roles ?? [],
      expected_version: Number(body.expected_version),
      actor_user_id: req.auth?.sub ?? "",
    });

    res.json(membership);
  }),
);

router.delete(
  "/v1/tenants/:tenantId/members/:membershipId",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.params.tenantId;
    const ctx = buildCtx(req, { tenantId });

    await membershipSvc.deleteMembership(ctx, {
      membership_id: req.params.membershipId,
      actor_user_id: req.auth?.sub ?? "",
    });

    res.status(204).send();
  }),
);

function normalizeRole(input: unknown): "admin" | "agent" | "viewer" {
  const raw = String(input ?? "agent").toLowerCase();
  if (raw === "admin" || raw === "owner") return "admin";
  if (raw === "viewer") return "viewer";
  return "agent";
}

export default router;
