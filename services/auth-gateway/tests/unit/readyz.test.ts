import express from 'express';
import request from 'supertest';
import sequelize from '../../src/db/sequelize';
import healthRoutes from '../../src/routes/public/health';

jest.mock('../../src/db/sequelize', () => ({
  __esModule: true,
  default: { authenticate: jest.fn() },
}));

const mockedSequelize = sequelize as unknown as {
  authenticate: jest.Mock;
};

function makeApp() {
  const app = express();
  app.use(healthRoutes);
  return app;
}

describe('readyz', () => {
  beforeEach(() => {
    mockedSequelize.authenticate.mockReset();
  });

  it('keeps /health as a pure liveness check', async () => {
    mockedSequelize.authenticate.mockRejectedValue(new Error('db down'));

    const res = await request(makeApp()).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mockedSequelize.authenticate).not.toHaveBeenCalled();
  });

  it('returns 200 from /readyz when the DB is reachable', async () => {
    mockedSequelize.authenticate.mockResolvedValue(undefined);

    const res = await request(makeApp()).get('/readyz');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mockedSequelize.authenticate).toHaveBeenCalledTimes(1);
  });

  it('returns 503 from /readyz when the DB is unreachable', async () => {
    mockedSequelize.authenticate.mockRejectedValue(new Error('db down'));

    const res = await request(makeApp()).get('/readyz');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ ok: false });
    expect(mockedSequelize.authenticate).toHaveBeenCalledTimes(1);
  });
});
