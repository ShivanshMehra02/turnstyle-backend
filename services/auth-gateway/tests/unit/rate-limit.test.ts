import express from 'express';
import request from 'supertest';
import { errorHandler } from '../../src/middlewares/errors';
import { rateLimit, resetRateLimit } from '../../src/middlewares/rate-limit';

function makeApp(max: number) {
  const app = express();
  app.use(rateLimit({ key: 'test', windowMs: 60_000, max }));
  app.get('/x', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('rateLimit', () => {
  beforeEach(() => {
    resetRateLimit();
  });

  it('lets requests through under the limit', async () => {
    const app = makeApp(3);
    for (let i = 0; i < 3; i++) {
      const res = await request(app).get('/x');
      expect(res.status).toBe(200);
    }
  });

  it('returns 429 once the limit is exceeded', async () => {
    const app = makeApp(2);
    await request(app).get('/x');
    await request(app).get('/x');
    const res = await request(app).get('/x');
    expect(res.status).toBe(429);
    expect(res.body.__type).toBe('TooManyRequestsException');
  });
});
