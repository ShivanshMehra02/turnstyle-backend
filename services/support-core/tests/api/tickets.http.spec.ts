// Hono routes via app.request(). Bypasses real auth-gateway by injecting a
// service token (which the auth middleware accepts without JWKS lookup).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import env from "../../src/config/env";
import { buildHttpApp } from "../../src/http/app";
import { deleteTenantData, newTenantId, seedTenant, seedUser } from "../helpers/db";

const tenantId = newTenantId();

beforeAll(async () => {
  await seedTenant(tenantId);
  await seedUser(tenantId);
});
afterAll(() => deleteTenantData(tenantId));

describe("HTTP /v1/tickets", () => {
  const app = buildHttpApp();
  const headers = {
    "x-service-token": env.SERVICE_SHARED_SECRET,
    "x-caller-service": "test-suite",
    "x-tenant-id": tenantId,
    "content-type": "application/json",
  };

  test("POST then GET roundtrip", async () => {
    const post = await app.request("/v1/tickets", {
      method: "POST",
      headers,
      body: JSON.stringify({
        category: "manual_review",
        priority: "normal",
        subject: "http test",
        description: "",
        subject_ref: "",
        idempotency_key: `http:${tenantId}:1`,
      }),
    });
    expect(post.status).toBe(201);
    const created = (await post.json()) as {
      ticket: { id: string; publicId: string };
    };
    expect(created.ticket.id).toBeTruthy();
    expect(created.ticket.publicId).toBeTruthy();

    // Route is keyed on public_id (TUR-N), not the row uuid — see the
    // docstring in src/http/routes/tickets.ts.
    const get = await app.request(`/v1/tickets/${created.ticket.publicId}`, {
      headers,
    });
    expect(get.status).toBe(200);
  });

  test("missing tenant header → 400", async () => {
    const res = await app.request("/v1/tickets/anything", {
      headers: { ...headers, "x-tenant-id": "" },
    });
    expect(res.status).toBe(400);
  });

  test("/healthz is unauthenticated", async () => {
    const res = await app.request("/healthz");
    expect(res.status).toBe(200);
  });
});
