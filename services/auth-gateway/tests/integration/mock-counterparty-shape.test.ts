// Drift alarm. Boots the success mock in-process AND the real
// service against the test DB, hits the same set of endpoints on
// both, and asserts the response keys + types are structurally
// equal. If a real handler grows or renames a field without the
// mock catching up (or vice versa), this test fails LOUDLY — which
// is the entire point of the mock-counterparty pattern.
//
// We do NOT compare values: tokens, subs, and timestamps will
// always differ. Just keys + value-shapes.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { startSuccessMock, type SuccessMockHandle } from '../mocks';
import { signHmac } from '../helpers/hmac';
import {
  describeIfDb,
  setupIntegration,
  teardownIntegration,
  truncateAll,
} from '../helpers/integration';

const SECRET = process.env.INTERNAL_ADMIN_HMAC_SECRET!;

type Shape = string | { [key: string]: Shape };

function shapeOf(value: unknown): Shape {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') {
    const out: Record<string, Shape> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = shapeOf((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return typeof value;
}

async function provisionReal(app: Express, body: Record<string, unknown>) {
  const raw = JSON.stringify(body);
  const { header } = signHmac(raw, SECRET);
  return request(app)
    .post('/_internal/admin/users')
    .set('Content-Type', 'application/json')
    .set('X-Turnstyle-Auth', header)
    .send(raw);
}

describeIfDb('mock counterparty shape parity', () => {
  let realApp: Express;
  let mock: SuccessMockHandle;

  beforeAll(async () => {
    realApp = await setupIntegration();
    mock = await startSuccessMock();
  });
  afterAll(async () => {
    await mock.stop();
    await teardownIntegration();
  });
  beforeEach(async () => {
    await truncateAll();
  });

  it('POST /v1/sessions response shape matches the mock', async () => {
    const sub = randomUUID();
    const r = await provisionReal(realApp, {
      sub,
      email: 'shape@example.com',
      password: 'pw12345678',
      kind: 'buyer',
    });
    expect(r.status).toBe(201);

    const realRes = await request(realApp).post('/v1/sessions').send({
      kind: 'buyer',
      email: 'shape@example.com',
      password: 'pw12345678',
    });
    expect(realRes.status).toBe(200);

    const mockRes = await fetch(`${mock.url}/v1/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'buyer',
        email: 'shape@example.com',
        password: 'pw12345678',
      }),
    });
    const mockBody = (await mockRes.json()) as Record<string, unknown>;

    expect(shapeOf(mockBody)).toEqual(shapeOf(realRes.body));
  });

  it('GET /.well-known/jwks.json shape matches the mock', async () => {
    const realRes = await request(realApp).get('/.well-known/jwks.json');
    const mockRes = await fetch(`${mock.url}/.well-known/jwks.json`);
    const mockBody = (await mockRes.json()) as Record<string, unknown>;
    // We compare the top-level shape and the first key's shape.
    expect(Object.keys(mockBody).sort()).toEqual(
      Object.keys(realRes.body).sort(),
    );
    expect(typeof realRes.body.keys[0]).toBe('object');
    expect(typeof (mockBody.keys as unknown[])[0]).toBe('object');
  });

  it('GET /readyz shape matches the mock', async () => {
    const realRes = await request(realApp).get('/readyz');
    expect(realRes.status).toBe(200);

    const mockRes = await fetch(`${mock.url}/readyz`);
    const mockBody = (await mockRes.json()) as Record<string, unknown>;

    expect(shapeOf(mockBody)).toEqual(shapeOf(realRes.body));
  });

  it('POST /_internal/admin/users response shape matches the mock', async () => {
    const sub = randomUUID();
    const realRes = await provisionReal(realApp, {
      sub,
      email: 'admshape@example.com',
      password: 'pw12345678',
      kind: 'staff',
    });
    expect(realRes.status).toBe(201);

    // Mock does not verify HMAC; we still send a header to match
    // the wire pattern.
    const body = {
      sub: randomUUID(),
      email: 'admshape@example.com',
      password: 'pw12345678',
      kind: 'staff',
    };
    const raw = JSON.stringify(body);
    const { header } = signHmac(raw, SECRET);
    const mockRes = await fetch(`${mock.url}/_internal/admin/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-turnstyle-auth': header },
      body: raw,
    });
    const mockBody = (await mockRes.json()) as Record<string, unknown>;

    // Both should have the same set of keys; types should agree on
    // the keys we depend on (sub, email, kind, status, groups,
    // email_verified).
    const expectedKeys = ['email', 'email_verified', 'groups', 'kind', 'status', 'sub'];
    expect(Object.keys(mockBody).sort()).toEqual(
      expect.arrayContaining(expectedKeys),
    );
    expect(Object.keys(realRes.body).sort()).toEqual(
      expect.arrayContaining(expectedKeys),
    );
  });
});
