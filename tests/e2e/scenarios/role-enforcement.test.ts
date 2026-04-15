/*
 * Scenario: role-based access enforcement across services.
 *
 * Uses seeded users:
 *   alice@acme.test  — admin  (can do everything)
 *   bob@acme.test    — agent  (operational staff, limited writes)
 *   carol@acme.test  — viewer (read-only)
 */

import { describe, it, expect } from 'vitest';
import { http, httpOk } from '../helpers/http.js';
import { endpoints } from '../helpers/endpoints.js';
import { signIn } from '../helpers/auth.js';

const tenantId = '11111111-1111-1111-1111-111111111111';

describe('role enforcement', () => {
  let adminBearer: string;
  let agentBearer: string;
  let viewerBearer: string;

  // Sign in all three users once before the suite.
  // Using beforeAll with retry-tolerant sign-in.
  beforeAll(async () => {
    [adminBearer, agentBearer, viewerBearer] = await Promise.all([
      signIn('staff', 'alice@acme.test', 'staff-pw'),
      signIn('staff', 'bob@acme.test', 'staff-pw'),
      signIn('staff', 'carol@acme.test', 'staff-pw'),
    ]);
  });

  // ---- identity-core: venue reads ----

  it('agent can read venues', async () => {
    const res = await http(
      `${endpoints.identityCore.http}/v1/venues`,
      { bearer: agentBearer, headers: { 'x-tenant-id': tenantId } },
    );
    expect(res.status).toBe(200);
  });

  it('viewer can read venues', async () => {
    const res = await http(
      `${endpoints.identityCore.http}/v1/venues`,
      { bearer: viewerBearer, headers: { 'x-tenant-id': tenantId } },
    );
    expect(res.status).toBe(200);
  });

  // ---- identity-core: venue writes (admin only) ----

  it('viewer cannot create venues (403)', async () => {
    const res = await http(
      `${endpoints.identityCore.http}/v1/venues`,
      {
        method: 'POST',
        bearer: viewerBearer,
        headers: { 'x-tenant-id': tenantId, 'idempotency-key': `test:venue:viewer:${Date.now()}` },
        body: { name: 'Forbidden Venue', city: 'Nowhere', country: 'US', timezone: 'UTC' },
      },
    );
    expect(res.status).toBe(403);
  });

  it('agent cannot create venues (403)', async () => {
    const res = await http(
      `${endpoints.identityCore.http}/v1/venues`,
      {
        method: 'POST',
        bearer: agentBearer,
        headers: { 'x-tenant-id': tenantId, 'idempotency-key': `test:venue:agent:${Date.now()}` },
        body: { name: 'Forbidden Venue', city: 'Nowhere', country: 'US', timezone: 'UTC' },
      },
    );
    expect(res.status).toBe(403);
  });

  // ---- identity-core: staff invite (admin only) ----

  it('agent cannot invite staff (403)', async () => {
    const res = await http(
      `${endpoints.identityCore.http}/v1/tenants/${tenantId}/staff`,
      {
        method: 'POST',
        bearer: agentBearer,
        headers: { 'idempotency-key': `test:invite:agent:${Date.now()}` },
        body: { email: 'should-not-exist@acme.test', role: 'agent' },
      },
    );
    expect(res.status).toBe(403);
  });

  it('viewer cannot invite staff (403)', async () => {
    const res = await http(
      `${endpoints.identityCore.http}/v1/tenants/${tenantId}/staff`,
      {
        method: 'POST',
        bearer: viewerBearer,
        headers: { 'idempotency-key': `test:invite:viewer:${Date.now()}` },
        body: { email: 'should-not-exist@acme.test', role: 'agent' },
      },
    );
    expect(res.status).toBe(403);
  });

  // ---- scanner-ingest: POST /v1/scans ----

  it('agent can call scanner-ingest POST /v1/scans', async () => {
    // Send a valid ScanRequest body so Pydantic doesn't reject before auth.
    // The QR won't resolve to a real ticket, but we just need to confirm
    // the auth layer accepts the agent token (expect 404 for unknown ticket,
    // not 401/403).
    const res = await http(
      `${endpoints.scannerIngest.http}/v1/scans`,
      {
        method: 'POST',
        bearer: agentBearer,
        headers: { 'x-tenant-id': tenantId },
        body: { qr: 'fake-qr-data', gate: 'gate-1' },
      },
    );
    // Anything other than 401/403 means the auth layer accepted us.
    expect([401, 403]).not.toContain(res.status);
  });

  it('viewer cannot call scanner-ingest POST /v1/scans (403)', async () => {
    const res = await http(
      `${endpoints.scannerIngest.http}/v1/scans`,
      {
        method: 'POST',
        bearer: viewerBearer,
        headers: { 'x-tenant-id': tenantId },
        body: { qr: 'fake-qr-data', gate: 'gate-1' },
      },
    );
    expect(res.status).toBe(403);
  });
});
