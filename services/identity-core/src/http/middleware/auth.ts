// HTTP auth middleware family for identity-core.
//
// Four flavors because the routes have different trust levels:
//
//   maybeAuth    — parse bearer if present, attach to req.auth; on
//                  invalid bearer, 401. Tolerates missing bearer.
//   requireUser  — bearer must verify. Handlers get req.auth populated
//                  with { sub, kind, groups, ... }.
//   requireStaff — requireUser PLUS kind must be 'staff' (or admin).
//   requireAdmin — platform-admin scope: either the dev-admin magic
//                  token OR a JWT with `platform-admin` in groups. POST
//                  /v1/tenants in dev ALSO allows no bearer — see the
//                  cold-start bootstrap requirement in the e2e suite.
//
// Dev-admin bearer is matched verbatim against env.DEV_ADMIN_BEARER.
// This is the string `tests/e2e/helpers/auth.ts::adminBearer()` returns,
// and lets cold-boot scripts and the e2e suite hit admin surfaces
// without fronting a full JWT issuance flow.

// ── JWT contract (canonical — see docs/prompts/fix/00-shared-preamble.md) ──
//
// Buyer JWT: sub = auth_id. No tenant_id in token. Tenant context from
// X-Tenant-Id header. buyer_id resolved from buyers.auth_id.
//
// Staff JWT: sub = user_id. cognito:groups carries tenant memberships
// as "tenant:<uuid>" and roles as "tenant:<uuid>:admin". Tenant context
// from groups (primary) or X-Tenant-Id header (fallback).
//
// Dev-admin: magic bearer from env.DEV_ADMIN_BEARER. Treated as staff
// with platform-admin group. Only valid in non-production.

import type { Request, Response, NextFunction } from "express";
import env from "@env";
import { verifyJwt, type VerifiedPrincipal } from "../lib/jwt";
import logger from "@/lib/logger";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: VerifiedPrincipal & { isDevAdmin?: boolean };
    }
  }
}

function extractBearer(req: Request): string | null {
  const h = req.header("authorization");
  if (!h) return null;
  const m = /^bearer\s+(.+)$/i.exec(h.trim());
  return m?.[1]?.trim() ?? null;
}

function isDevAdminToken(token: string): boolean {
  return env.NODE_ENV !== "production" && token === env.DEV_ADMIN_BEARER;
}

async function resolveBearer(
  token: string,
): Promise<(VerifiedPrincipal & { isDevAdmin: boolean }) | null> {
  if (isDevAdminToken(token)) {
    return {
      sub: "dev-admin",
      kind: "staff",
      groups: ["platform-admin"],
      email: undefined,
      raw: {},
      isDevAdmin: true,
    };
  }
  try {
    const principal = await verifyJwt(token);
    return { ...principal, isDevAdmin: false };
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "jwt verification failed");
    return null;
  }
}

export async function maybeAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearer(req);
  if (!token) return next();
  const principal = await resolveBearer(token);
  if (principal) req.auth = principal;
  next();
}

export async function requireUser(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: "missing bearer token" });
    return;
  }
  const principal = await resolveBearer(token);
  if (!principal) {
    res.status(401).json({ error: "invalid bearer token" });
    return;
  }
  req.auth = principal;
  next();
}

export async function requireStaff(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireUser(req, res, async () => {
    if (!req.auth) {
      res.status(401).json({ error: "unauthenticated" });
      return;
    }
    if (req.auth.kind === "buyer") {
      res.status(403).json({ error: "staff token required" });
      return;
    }
    next();
  });
}

export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireUser(req, res, async () => {
    if (!req.auth) {
      res.status(401).json({ error: "unauthenticated" });
      return;
    }
    const isPlatformAdmin =
      req.auth.isDevAdmin || req.auth.groups.includes("platform-admin");
    if (!isPlatformAdmin) {
      res.status(403).json({ error: "platform-admin required" });
      return;
    }
    next();
  });
}

// Tenant-level admin: staff must hold the `admin` role for the specific
// tenant OR be a platform-admin. Resolves tenantId from route params
// (`:tenantId`) or the `X-Tenant-Id` header.
export async function requireTenantAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireStaff(req, res, async () => {
    if (!req.auth) {
      res.status(401).json({ error: "unauthenticated" });
      return;
    }
    // Tenant from route param (e.g., /v1/tenants/:tenantId) or header.
    // Staff JWTs also carry tenant membership in cognito:groups — we
    // verify against that below (isTenantAdmin check).
    const tenantId = req.params.tenantId || req.header("x-tenant-id") || "";
    const isTenantAdmin =
      req.auth.isDevAdmin ||
      req.auth.groups.includes("platform-admin") ||
      req.auth.groups.includes(`tenant:${tenantId}:admin`);
    if (!isTenantAdmin) {
      res.status(403).json({ error: "tenant admin required" });
      return;
    }
    next();
  });
}

// POST /v1/tenants is a bootstrap endpoint and must be reachable without
// any bearer in dev (tenant-bootstrap.e2e sends no bearer). In production
// callers supply a real admin token and we gate on it — same as
// requireAdmin. Tolerant in dev, strict in prod.
export async function requireAdminOrBootstrap(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearer(req);
  if (!token) {
    if (env.NODE_ENV === "production") {
      res.status(401).json({ error: "missing bearer token" });
      return;
    }
    // Dev / test: accept unauthenticated bootstrap.
    next();
    return;
  }
  return requireAdmin(req, res, next);
}
