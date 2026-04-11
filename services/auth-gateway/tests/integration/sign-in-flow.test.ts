// Sign-in flow: happy path, wrong kind, wrong password, lockout.
// Provisions the user via the internal admin API to exercise the
// real path identity-core would take. Skipped without RUN_INTEGRATION.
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

async function provision(app: Express, body: object) {
  const raw = JSON.stringify(body);
  const { header } = signHmac(raw, SECRET);
  return request(app)
    .post('/_internal/admin/users')
    .set('Content-Type', 'application/json')
    .set('X-Turnstyle-Auth', header)
    .send(raw);
}

describeIfDb('public sign-in flow', () => {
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

  const user = {
    sub: '',
    email: 'staff@example.com',
    password: 'pw12345678',
    kind: 'staff' as const,
  };

  beforeEach(async () => {
    user.sub = randomUUID();
    const r = await provision(app, user);
    expect(r.status).toBe(201);
  });

  it('returns tokens on a correct sign-in', async () => {
    const res = await request(app).post('/auth/sign-in').send({
      email: user.email,
      password: user.password,
      kind: user.kind,
    });
    expect(res.status).toBe(200);
    expect(res.body.access_token).toEqual(expect.any(String));
    expect(res.body.refresh_token).toEqual(expect.any(String));
    expect(res.body.token_type).toBe('Bearer');
  });

  it('rejects with the same generic error on wrong kind', async () => {
    const res = await request(app).post('/auth/sign-in').send({
      email: user.email,
      password: user.password,
      kind: 'buyer',
    });
    expect(res.status).toBe(401);
    expect(res.body.__type).toBe('NotAuthorizedException');
  });

  it('rejects on wrong password', async () => {
    const res = await request(app).post('/auth/sign-in').send({
      email: user.email,
      password: 'wrong',
      kind: user.kind,
    });
    expect(res.status).toBe(401);
  });

  it('locks the account after 5 bad attempts', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app).post('/auth/sign-in').send({
        email: user.email,
        password: 'wrong',
        kind: user.kind,
      });
    }
    // 6th attempt — even with correct password — sees the lock.
    const res = await request(app).post('/auth/sign-in').send({
      email: user.email,
      password: user.password,
      kind: user.kind,
    });
    expect(res.status).toBe(429);
    expect(res.body.__type).toBe('TooManyRequestsException');
  });
});
