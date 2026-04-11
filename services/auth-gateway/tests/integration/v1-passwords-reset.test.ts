// /v1/passwords/reset is the change-password-with-current-password
// flow, used by the staff invite path: temp password becomes the
// "current" password the user trades in for a real one. The
// e2e auth-seam-staff scenario calls this endpoint after invite.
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

async function provisionForcedReset(
  app: Express,
  email: string,
  password: string,
): Promise<void> {
  const body = {
    sub: randomUUID(),
    email,
    password,
    kind: 'staff',
    status: 'force_password_reset',
    groups: ['tenant:abc:admin'],
  };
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

describeIfDb('v1 passwords reset (current-password change)', () => {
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

  it('exchanges temp password for new one and lets staff sign in', async () => {
    const email = 'invitee@example.com';
    await provisionForcedReset(app, email, 'temp-password');

    // Sign-in with the temp password is refused (force_password_reset).
    const blocked = await request(app).post('/v1/sessions').send({
      kind: 'staff',
      email,
      password: 'temp-password',
    });
    expect(blocked.status).toBe(401);

    // Reset uses the temp as currentPassword.
    const reset = await request(app).post('/v1/passwords/reset').send({
      email,
      currentPassword: 'temp-password',
      newPassword: 'pw-newhotness',
    });
    expect(reset.status).toBe(204);

    // Old (temp) no longer works.
    const oldFail = await request(app).post('/v1/sessions').send({
      kind: 'staff',
      email,
      password: 'temp-password',
    });
    expect(oldFail.status).toBe(401);

    // New password works.
    const ok = await request(app).post('/v1/sessions').send({
      kind: 'staff',
      email,
      password: 'pw-newhotness',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toEqual(expect.any(String));
  });

  it('rejects with the same generic error on wrong current password', async () => {
    const email = 'wrong@example.com';
    await provisionForcedReset(app, email, 'right-temp');
    const res = await request(app).post('/v1/passwords/reset').send({
      email,
      currentPassword: 'wrong-temp',
      newPassword: 'pw-newhotness',
    });
    expect(res.status).toBe(401);
    expect(res.body.__type).toBe('NotAuthorizedException');
  });
});
