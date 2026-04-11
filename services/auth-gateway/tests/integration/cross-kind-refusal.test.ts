// Cross-kind refusal: a staff credential cannot be used to mint a
// buyer token and vice versa. This is the boundary that prevents a
// stolen storefront credential from becoming a back-office credential
// even though the JWT signature would otherwise be valid. The error
// returned MUST be the generic NotAuthorizedException — the same one
// returned for bad-password — so callers can't enumerate kinds.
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

describeIfDb('cross-kind refusal', () => {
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

  async function provision(kind: 'staff' | 'buyer', email: string) {
    const body = { sub: randomUUID(), email, password: 'pw12345678', kind };
    const raw = JSON.stringify(body);
    const { header } = signHmac(raw, SECRET);
    await request(app)
      .post('/_internal/admin/users')
      .set('Content-Type', 'application/json')
      .set('X-Turnstyle-Auth', header)
      .send(raw);
    return body;
  }

  it('refuses a buyer signing in as staff', async () => {
    const u = await provision('buyer', 'b@example.com');
    const res = await request(app).post('/auth/sign-in').send({
      email: u.email,
      password: u.password,
      kind: 'staff',
    });
    expect(res.status).toBe(401);
    expect(res.body.__type).toBe('NotAuthorizedException');
  });

  it('refuses a staff signing in as buyer', async () => {
    const u = await provision('staff', 's@example.com');
    const res = await request(app).post('/auth/sign-in').send({
      email: u.email,
      password: u.password,
      kind: 'buyer',
    });
    expect(res.status).toBe(401);
    expect(res.body.__type).toBe('NotAuthorizedException');
  });
});
