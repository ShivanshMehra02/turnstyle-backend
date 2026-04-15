// Staff invite REST route.
//
//   POST /v1/tenants/:tenantId/staff    — admin-bearer: creates a staff
//                                         user under the specified tenant,
//                                         provisions the auth-gateway
//                                         credential, returns the temp
//                                         password so the e2e flow can
//                                         drive the password-reset step.
//
// The cognito:groups claim on the resulting staff token is shaped
// `tenant:<tenantId>:<role>` via user.service.staffGroupsFor — this is
// what scanner-ingest parses to resolve the caller's tenant on scan.

import { Router } from "express";
import { randomUUID } from "node:crypto";
import * as userSvc from "@/services/user.service";
import type { UserRole } from "@/models/user.model";
import { requireTenantAdmin } from "../middleware/auth";
import { asyncHandler } from "../middleware/error";
import { buildCtx } from "../lib/request-context";
import { invalidArgument } from "@/lib/errors";

const router = Router();

function normalizeRole(input: unknown): UserRole {
  // Accept both identity-core's internal role names ('admin' | 'agent' |
  // 'viewer') AND the e2e test's shorthand ('staff' → 'agent',
  // 'owner' → 'admin'). Default to 'agent'.
  const raw = String(input ?? "agent").toLowerCase();
  if (raw === "admin" || raw === "owner") return "admin";
  if (raw === "viewer") return "viewer";
  return "agent";
}

router.post(
  "/v1/tenants/:tenantId/staff",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.params.tenantId;
    if (!tenantId) throw invalidArgument("tenantId required", "tenantId");
    const { email, role, display_name } = req.body ?? {};
    if (!email) throw invalidArgument("email required", "email");

    // Mutating: idempotency-key required by the domain service. The
    // e2e helper doesn't set it explicitly, so we synthesize one from
    // tenant+email — same email against same tenant must resolve to
    // the same user, which is the semantics of a staff invite anyway.
    const ctx = buildCtx({ ...req, header: req.header.bind(req) } as any, {
      tenantId,
      mutating: false,
    });
    ctx.idempotency_key =
      req.header("idempotency-key") ||
      req.header("x-idempotency-key") ||
      `invite-staff:${tenantId}:${email}`;

    const { user, temp_password, replayed } = await userSvc.createUser(ctx, {
      email: String(email),
      display_name: String(display_name ?? email),
      role: normalizeRole(role),
    });

    res.status(replayed ? 200 : 201).json({
      userId: user.user_id,
      tempPassword: temp_password,
      replayed,
    });
  }),
);

export default router;
