// Refresh + sign-out flow. Asserts rotation: the OLD refresh token
// must be unusable after a successful refresh, and sign-out makes
// the current refresh token unusable too.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { signHmac } from '../helpers/hmac';
import {
  describeIfDb,
  setupIntegration,
  teardownIntegration,
  truncateAll,
} from '../helpers/integration';

const SECRET = process.env.INTERNAL_ADMIN_HMAC_SECRET!;

async function provisionAndSignIn(app: Express): Promise<{ refresh: string }> {
  const sub = randomUUID();
  const body = {
    sub,
    email: `u-${sub}@example.com`,
    password: 'pw12345678',
    kind: 'buyer' as const,
  };
  const raw = JSON.stringify(body);
  const { header } = signHmac(raw, SECRET);
  await request(app)
    .post('/_internal/admin/users')
    .set('Content-Type', 'application/json')
    .set('X-Turnstyle-Auth', header)
    .send(raw);
  const res = await request(app).post('/auth/sign-in').send({
    email: body.email,
    password: body.password,
    kind: body.kind,
  });
  return { refresh: res.body.refresh_token };
}

describeIfDb('refresh flow', () => {
  let app: Express;

  beforeAll(async () => {
    app = await setupIntegration();
  });
  afterAll(async () => {
    await teardownIntegration();
  });
  beforeEach(async () => {
    await truncateAll();
  });

  it('rotates: old refresh token stops working after a refresh', async () => {
    const { refresh } = await provisionAndSignIn(app);

    const r1 = await request(app)
      .post('/auth/refresh')
      .send({ refresh_token: refresh });
    expect(r1.status).toBe(200);
    const newRefresh = r1.body.refresh_token;
    expect(newRefresh).not.toBe(refresh);

    const r2 = await request(app)
      .post('/auth/refresh')
      .send({ refresh_token: refresh });
    expect(r2.status).toBe(401);

    const r3 = await request(app)
      .post('/auth/refresh')
      .send({ refresh_token: newRefresh });
    expect(r3.status).toBe(200);
  });

  it('sign-out revokes the current refresh token', async () => {
    const { refresh } = await provisionAndSignIn(app);
    const so = await request(app)
      .post('/auth/sign-out')
      .send({ refresh_token: refresh });
    expect(so.status).toBe(204);
    const after = await request(app)
      .post('/auth/refresh')
      .send({ refresh_token: refresh });
    expect(after.status).toBe(401);
  });
});
