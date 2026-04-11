// Integration coverage for the camelCase /v1/sessions surface that
// the e2e helpers (tests/e2e/helpers/auth.ts) call. Same provisioning
// helper as the legacy sign-in test, just a different wire shape on
// the way out.
import { randomUUID } from 'node:crypto';
import { importJWK, jwtVerify, type JWK } from 'jose';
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

async function provision(
  app: Express,
  body: Record<string, unknown>,
): Promise<void> {
  const raw = JSON.stringify(body);
  const { header } = signHmac(raw, SECRET);
  const r = await request(app)
    .post('/_internal/admin/users')
    .set('Content-Type', 'application/json')
    .set('X-Turnstyle-Auth', header)
    .send(raw);
  if (r.status !== 201) {
    throw new Error(`provision failed: ${r.status} ${JSON.stringify(r.body)}`);
  }
}

describeIfDb('v1 sessions surface', () => {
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

  it('POST /v1/sessions returns camelCase tokens that verify against JWKS', async () => {
    const sub = randomUUID();
    await provision(app, {
      sub,
      email: 'v1@example.com',
      password: 'pw12345678',
      kind: 'staff',
      groups: ['tenant:abc:admin'],
    });

    const res = await request(app).post('/v1/sessions').send({
      kind: 'staff',
      email: 'v1@example.com',
      password: 'pw12345678',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
        expiresIn: expect.any(Number),
        refreshExpiresIn: expect.any(Number),
        tokenType: 'Bearer',
        sub,
      }),
    );

    const jwks = await request(app).get('/.well-known/jwks.json');
    const jwk = jwks.body.keys[0] as JWK;
    const key = await importJWK(jwk, 'RS256');
    const { payload } = await jwtVerify(res.body.accessToken, key, {
      issuer: process.env.JWT_ISSUER,
      audience: process.env.JWT_AUDIENCE,
    });
    expect(payload.sub).toBe(sub);
    expect(payload['cognito:groups']).toEqual(['tenant:abc:admin']);
  });

  it('POST /v1/sessions/refresh rotates and DELETE /v1/sessions revokes', async () => {
    const sub = randomUUID();
    await provision(app, {
      sub,
      email: 'v1r@example.com',
      password: 'pw12345678',
      kind: 'buyer',
    });
    const signIn = await request(app).post('/v1/sessions').send({
      kind: 'buyer',
      email: 'v1r@example.com',
      password: 'pw12345678',
    });
    const oldRefresh = signIn.body.refreshToken;

    const refreshed = await request(app)
      .post('/v1/sessions/refresh')
      .send({ refreshToken: oldRefresh });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refreshToken).not.toBe(oldRefresh);

    // Old refresh now fails (rotation).
    const replay = await request(app)
      .post('/v1/sessions/refresh')
      .send({ refreshToken: oldRefresh });
    expect(replay.status).toBe(401);

    // Sign-out via DELETE.
    const out = await request(app)
      .delete('/v1/sessions')
      .send({ refreshToken: refreshed.body.refreshToken });
    expect(out.status).toBe(204);

    const after = await request(app)
      .post('/v1/sessions/refresh')
      .send({ refreshToken: refreshed.body.refreshToken });
    expect(after.status).toBe(401);
  });
});
