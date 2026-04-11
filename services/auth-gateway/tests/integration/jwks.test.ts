// Verify the JWKS endpoint returns a key that can validate a token
// minted by the same service. We use `jose` for verification rather
// than `aws-jwt-verify` (the prompt mentions the latter but it's an
// extra dependency for what amounts to the same JWK round-trip).
// Documented as a deviation in the changelog.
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

describeIfDb('jwks endpoint', () => {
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

  it('publishes a key that verifies a freshly-minted access token', async () => {
    const sub = randomUUID();
    const provBody = {
      sub,
      email: 'jwk@example.com',
      password: 'pw12345678',
      kind: 'staff' as const,
      groups: ['admins'],
    };
    const raw = JSON.stringify(provBody);
    const { header } = signHmac(raw, SECRET);
    await request(app)
      .post('/_internal/admin/users')
      .set('Content-Type', 'application/json')
      .set('X-Turnstyle-Auth', header)
      .send(raw);

    const signIn = await request(app).post('/auth/sign-in').send({
      email: provBody.email,
      password: provBody.password,
      kind: provBody.kind,
    });
    expect(signIn.status).toBe(200);
    const accessToken = signIn.body.access_token as string;

    const jwks = await request(app).get('/.well-known/jwks.json');
    expect(jwks.status).toBe(200);
    expect(Array.isArray(jwks.body.keys)).toBe(true);
    const jwk = jwks.body.keys[0] as JWK;
    const key = await importJWK(jwk, 'RS256');
    const { payload, protectedHeader } = await jwtVerify(accessToken, key, {
      issuer: process.env.JWT_ISSUER,
      audience: process.env.JWT_AUDIENCE,
    });
    expect(payload.sub).toBe(sub);
    expect(payload.token_use).toBe('access');
    expect(payload['cognito:groups']).toEqual(['admins']);
    expect(payload['cognito:user_kind']).toBe('staff');
    expect(protectedHeader.kid).toBe(jwk.kid);
  });
});
