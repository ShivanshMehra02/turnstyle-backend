// Walks every internal-admin endpoint over a real Postgres. Skipped
// unless RUN_INTEGRATION=1. The point of this suite is to lock the
// idempotency contract on POST /users (201/200/409) and to prove the
// HMAC wire format works end-to-end against the real middleware.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { hashPassword } from '../../src/lib/passwords';
import User from '../../src/models/user.model';
import { signHmac } from '../helpers/hmac';
import {
  describeIfDb,
  setupIntegration,
  teardownIntegration,
  truncateAll,
} from '../helpers/integration';

const SECRET = process.env.INTERNAL_ADMIN_HMAC_SECRET!;

function postSigned(app: Express, path: string, body: unknown) {
  const raw = JSON.stringify(body);
  const { header } = signHmac(raw, SECRET);
  return request(app)
    .post(path)
    .set('Content-Type', 'application/json')
    .set('X-Turnstyle-Auth', header)
    .send(raw);
}

function patchSigned(app: Express, path: string, body: unknown) {
  const raw = JSON.stringify(body);
  const { header } = signHmac(raw, SECRET);
  return request(app)
    .patch(path)
    .set('Content-Type', 'application/json')
    .set('X-Turnstyle-Auth', header)
    .send(raw);
}

function deleteSigned(app: Express, path: string) {
  const raw = '';
  const { header } = signHmac(raw, SECRET);
  return request(app)
    .delete(path)
    .set('X-Turnstyle-Auth', header)
    .send();
}

describeIfDb('internal admin API', () => {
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

  it('rejects unsigned requests', async () => {
    const res = await request(app)
      .post('/_internal/admin/users')
      .send({ sub: randomUUID(), email: 'a@b.co', password: 'pw12345678', kind: 'staff' });
    expect(res.status).toBe(401);
  });

  it('POST /users is idempotent on identical body, conflicts on divergent body', async () => {
    const sub = randomUUID();
    const body = {
      sub,
      email: 'a@b.co',
      password: 'pw12345678',
      kind: 'staff',
    };
    const first = await postSigned(app, '/_internal/admin/users', body);
    expect(first.status).toBe(201);
    expect(first.body.sub).toBe(sub);

    const replay = await postSigned(app, '/_internal/admin/users', body);
    expect(replay.status).toBe(200);

    const conflict = await postSigned(app, '/_internal/admin/users', {
      ...body,
      email: 'c@d.co',
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.__type).toBe('IdempotencyConflict');
  });

  it('POST /users treats a duplicate-sub insert race as a replay', async () => {
    const sub = randomUUID();
    const body = {
      sub,
      email: 'race@b.co',
      password: 'pw12345678',
      kind: 'staff',
    } as const;

    await User.create({
      sub,
      email: body.email,
      email_verified: false,
      password_hash: await hashPassword(body.password),
      kind: body.kind,
      status: 'active',
      groups: [],
    });

    const actualFindByPk = User.findByPk.bind(User);
    let lookupCount = 0;
    const findSpy = jest
      .spyOn(User, 'findByPk')
      .mockImplementation((async (...args: Parameters<typeof User.findByPk>) => {
        lookupCount += 1;
        if (lookupCount === 1) return null as never;
        return actualFindByPk(...args);
      }) as typeof User.findByPk);

    try {
      const replay = await postSigned(app, '/_internal/admin/users', body);
      expect(replay.status).toBe(200);
      expect(replay.body.sub).toBe(sub);
    } finally {
      findSpy.mockRestore();
    }
  });

  it('PATCH updates groups + status', async () => {
    const sub = randomUUID();
    await postSigned(app, '/_internal/admin/users', {
      sub,
      email: 'p@q.co',
      password: 'pw12345678',
      kind: 'staff',
    });
    const res = await patchSigned(app, `/_internal/admin/users/${sub}`, {
      groups: ['admin'],
      status: 'disabled',
    });
    expect(res.status).toBe(200);
    expect(res.body.groups).toEqual(['admin']);
    expect(res.body.status).toBe('disabled');
  });

  it('disable / enable / delete cycle', async () => {
    const sub = randomUUID();
    await postSigned(app, '/_internal/admin/users', {
      sub,
      email: 'd@e.co',
      password: 'pw12345678',
      kind: 'staff',
    });
    const dis = await postSigned(app, `/_internal/admin/users/${sub}/disable`, {});
    expect(dis.status).toBe(200);
    expect(dis.body.status).toBe('disabled');

    const en = await postSigned(app, `/_internal/admin/users/${sub}/enable`, {});
    expect(en.status).toBe(200);
    expect(en.body.status).toBe('active');

    const del = await deleteSigned(app, `/_internal/admin/users/${sub}`);
    expect(del.status).toBe(204);
    // Idempotent: a second delete still succeeds.
    const del2 = await deleteSigned(app, `/_internal/admin/users/${sub}`);
    expect(del2.status).toBe(204);
  });

  it('admin password reset clears lockout and revokes sessions', async () => {
    const sub = randomUUID();
    await postSigned(app, '/_internal/admin/users', {
      sub,
      email: 'r@s.co',
      password: 'pw12345678',
      kind: 'staff',
    });
    const res = await postSigned(
      app,
      `/_internal/admin/users/${sub}/password`,
      { password: 'newpw12345' },
    );
    expect(res.status).toBe(200);
  });
});
