// Password-reset flow. The two interesting properties:
//   1. /request always returns 204 — even for non-existent emails —
//      so the endpoint can't be used to enumerate accounts. We assert
//      via the spy mailer that the mail call only happens for the
//      real address.
//   2. /confirm rotates the password, marks the row consumed, and
//      revokes every existing session for the sub.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { signHmac } from '../helpers/hmac';
import {
  describeIfDb,
  setupIntegration,
  teardownIntegration,
  truncateAll,
  sequelize,
} from '../helpers/integration';
import { setMailer, type Mailer } from '../../src/lib/mailer';
import PasswordResetToken from '../../src/models/password-reset-token.model';

const SECRET = process.env.INTERNAL_ADMIN_HMAC_SECRET!;

class SpyMailer implements Mailer {
  calls: Array<{ email: string; token: string }> = [];
  async sendPasswordReset(args: { email: string; token: string }) {
    this.calls.push(args);
  }
}

describeIfDb('password reset flow', () => {
  let app: Express;
  let spy: SpyMailer;

  beforeAll(async () => {
    app = await setupIntegration();
  });
  afterAll(async () => {
    await teardownIntegration();
  });
  beforeEach(async () => {
    await truncateAll();
    spy = new SpyMailer();
    setMailer(spy);
  });

  async function provision(email: string): Promise<{ sub: string; password: string }> {
    const sub = randomUUID();
    const body = { sub, email, password: 'pw12345678', kind: 'buyer' as const };
    const raw = JSON.stringify(body);
    const { header } = signHmac(raw, SECRET);
    await request(app)
      .post('/_internal/admin/users')
      .set('Content-Type', 'application/json')
      .set('X-Turnstyle-Auth', header)
      .send(raw);
    return { sub, password: body.password };
  }

  it('returns 204 for an unknown email and does NOT call the mailer', async () => {
    const res = await request(app)
      .post('/auth/password/reset/request')
      .send({ email: 'nobody@example.com' });
    expect(res.status).toBe(204);
    expect(spy.calls.length).toBe(0);
  });

  it('returns 204 for a known email AND calls the mailer', async () => {
    await provision('known@example.com');
    const res = await request(app)
      .post('/auth/password/reset/request')
      .send({ email: 'known@example.com' });
    expect(res.status).toBe(204);
    expect(spy.calls.length).toBe(1);
    expect(spy.calls[0]!.email).toBe('known@example.com');
  });

  it('confirms the reset, lets the new password sign in, blocks the old token from reuse', async () => {
    const { sub } = await provision('flow@example.com');
    await request(app)
      .post('/auth/password/reset/request')
      .send({ email: 'flow@example.com' });
    const token = spy.calls[0]!.token;

    const ok = await request(app)
      .post('/auth/password/reset/confirm')
      .send({ reset_token: token, new_password: 'brand-new-pw' });
    expect(ok.status).toBe(204);

    // Old password no longer works.
    const oldPw = await request(app).post('/auth/sign-in').send({
      email: 'flow@example.com',
      password: 'pw12345678',
      kind: 'buyer',
    });
    expect(oldPw.status).toBe(401);

    // New password works.
    const newPw = await request(app).post('/auth/sign-in').send({
      email: 'flow@example.com',
      password: 'brand-new-pw',
      kind: 'buyer',
    });
    expect(newPw.status).toBe(200);

    // Token row is marked consumed.
    const row = await PasswordResetToken.findOne({ where: { user_sub: sub } });
    expect(row?.consumed_at).toBeTruthy();

    // Replay of the same token fails generically.
    const replay = await request(app)
      .post('/auth/password/reset/confirm')
      .send({ reset_token: token, new_password: 'another' });
    expect(replay.status).toBe(400);
  });

  it('rejects an expired reset token with the same generic error', async () => {
    await provision('exp@example.com');
    await request(app)
      .post('/auth/password/reset/request')
      .send({ email: 'exp@example.com' });
    const token = spy.calls[0]!.token;

    // Backdate the row's expiry directly via SQL.
    await sequelize.query(
      "UPDATE password_reset_tokens SET expires_at = NOW() - INTERVAL '1 hour'",
    );

    const res = await request(app)
      .post('/auth/password/reset/confirm')
      .send({ reset_token: token, new_password: 'whatever-strong' });
    expect(res.status).toBe(400);
  });
});
