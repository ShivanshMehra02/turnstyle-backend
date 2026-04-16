// Staff JWT middleware: platform-admin vs tenant-staff branching.
//
// Covers the canonical scoping rule:
//   - platform admin: JWT `platform_admin` flag (or dev shorthand).
//     Default cross-tenant (tenantId=null). X-Tenant-Id opts into a
//     target tenant; the admin tenant itself is treated as "no target".
//   - tenant staff: tenant comes from the JWT; X-Tenant-Id is IGNORED.
//
// This is a unit test — no DB — so we mount the middleware on a
// throwaway Hono app and echo c.var back as JSON.

import { test, expect, describe } from "bun:test";
import { Hono } from "hono";
import { staffJwtMiddleware, makeDevStaffToken } from "../../src/http/middleware/staffJwt";
import env from "../../src/config/env";

const TENANT_X = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const TENANT_Y = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const USER = "cccccccc-cccc-cccc-cccc-cccccccccccc";

function buildEchoApp(): Hono {
  const app = new Hono();
  app.use("*", staffJwtMiddleware);
  app.get("/echo", (c) =>
    c.json({
      userId: c.get("userId" as never) as string,
      isPlatformAdmin: c.get("isPlatformAdmin" as never) as boolean,
      jwtTenantId: c.get("jwtTenantId" as never) as string | null,
      targetTenantId: c.get("targetTenantId" as never) as string | null,
      tenantId: c.get("tenantId" as never) as string | null,
    }),
  );
  return app;
}

describe("staffJwtMiddleware — platform-admin branch", () => {
  test("platform admin with no X-Tenant-Id runs cross-tenant (tenantId=null)", async () => {
    const app = buildEchoApp();
    const token = makeDevStaffToken({
      tenant_id: env.ADMIN_TENANT_ID,
      user_id: USER,
      roles: ["admin"],
      platform_admin: true,
    });
    const res = await app.request("/echo", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.isPlatformAdmin).toBe(true);
    expect(body.jwtTenantId).toBeNull();
    expect(body.targetTenantId).toBeNull();
    expect(body.tenantId).toBeNull();
  });

  test("platform admin with X-Tenant-Id targets that tenant", async () => {
    const app = buildEchoApp();
    const token = makeDevStaffToken({
      tenant_id: env.ADMIN_TENANT_ID,
      user_id: USER,
      roles: ["admin"],
      platform_admin: true,
    });
    const res = await app.request("/echo", {
      headers: {
        authorization: `Bearer ${token}`,
        "x-tenant-id": TENANT_X,
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.isPlatformAdmin).toBe(true);
    expect(body.targetTenantId).toBe(TENANT_X);
    expect(body.tenantId).toBe(TENANT_X);
  });

  test("platform admin targeting the admin tenant itself is treated as cross-tenant", async () => {
    const app = buildEchoApp();
    const token = makeDevStaffToken({
      tenant_id: env.ADMIN_TENANT_ID,
      user_id: USER,
      roles: ["admin"],
      platform_admin: true,
    });
    const res = await app.request("/echo", {
      headers: {
        authorization: `Bearer ${token}`,
        "x-tenant-id": env.ADMIN_TENANT_ID,
      },
    });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.targetTenantId).toBeNull();
    expect(body.tenantId).toBeNull();
  });
});

describe("staffJwtMiddleware — tenant-staff branch", () => {
  test("tenant staff: tenantId comes from the JWT, X-Tenant-Id is IGNORED", async () => {
    const app = buildEchoApp();
    const token = makeDevStaffToken({
      tenant_id: TENANT_X,
      user_id: USER,
      roles: ["admin"],
    });
    // Deliberately pass a DIFFERENT tenant via the header — it must not
    // shift context. A staff member can't impersonate another tenant by
    // flipping a header.
    const res = await app.request("/echo", {
      headers: {
        authorization: `Bearer ${token}`,
        "x-tenant-id": TENANT_Y,
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.isPlatformAdmin).toBe(false);
    expect(body.jwtTenantId).toBe(TENANT_X);
    expect(body.targetTenantId).toBeNull();
    expect(body.tenantId).toBe(TENANT_X);
  });
});

describe("staffJwtMiddleware — rejections", () => {
  test("no bearer token → 401", async () => {
    const app = buildEchoApp();
    const res = await app.request("/echo");
    expect(res.status).toBe(401);
  });

  test("malformed dev-staff token → 401", async () => {
    const app = buildEchoApp();
    const res = await app.request("/echo", {
      headers: { authorization: "Bearer dev-staff.not-base64" },
    });
    expect(res.status).toBe(401);
  });

  test("non-admin role → 403", async () => {
    const app = buildEchoApp();
    const token = makeDevStaffToken({
      tenant_id: TENANT_X,
      user_id: USER,
      roles: ["viewer"],
    });
    const res = await app.request("/echo", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(403);
  });
});
