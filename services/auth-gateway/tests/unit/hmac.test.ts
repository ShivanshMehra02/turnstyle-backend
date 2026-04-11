// Unit tests for the requireHmac middleware. We mount it on a tiny
// throwaway Express app instead of going through buildApp() — this
// keeps the test focused on the middleware contract and avoids
// dragging the model layer in.
import express from 'express';
import request from 'supertest';
import { requireHmac } from '../../src/middlewares/hmac';
import { errorHandler } from '../../src/middlewares/errors';
import { signHmac } from '../helpers/hmac';

interface RawBodyReq extends express.Request {
  rawBody?: Buffer;
}

const SECRET = process.env.INTERNAL_ADMIN_HMAC_SECRET!;

function makeApp() {
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as RawBodyReq).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.post('/protected', requireHmac, (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('requireHmac', () => {
  const body = { hello: 'world' };
  const raw = JSON.stringify(body);

  it('accepts a fresh, valid signature', async () => {
    const app = makeApp();
    const { header } = signHmac(raw, SECRET);
    const res = await request(app)
      .post('/protected')
      .set('Content-Type', 'application/json')
      .set('X-Turnstyle-Auth', header)
      .send(raw);
    expect(res.status).toBe(200);
  });

  it('rejects a missing header', async () => {
    const app = makeApp();
    const res = await request(app)
      .post('/protected')
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(res.status).toBe(401);
    expect(res.body.__type).toBe('NotAuthorizedException');
  });

  it('rejects a tampered body', async () => {
    const app = makeApp();
    const { header } = signHmac(raw, SECRET);
    const res = await request(app)
      .post('/protected')
      .set('Content-Type', 'application/json')
      .set('X-Turnstyle-Auth', header)
      .send(JSON.stringify({ hello: 'mars' }));
    expect(res.status).toBe(401);
  });

  it('rejects a stale timestamp (>60s skew)', async () => {
    const app = makeApp();
    const { header } = signHmac(raw, SECRET, Math.floor(Date.now() / 1000) - 120);
    const res = await request(app)
      .post('/protected')
      .set('Content-Type', 'application/json')
      .set('X-Turnstyle-Auth', header)
      .send(raw);
    expect(res.status).toBe(401);
  });

  it('rejects a malformed header', async () => {
    const app = makeApp();
    const res = await request(app)
      .post('/protected')
      .set('Content-Type', 'application/json')
      .set('X-Turnstyle-Auth', 'garbage')
      .send(raw);
    expect(res.status).toBe(401);
  });
});
