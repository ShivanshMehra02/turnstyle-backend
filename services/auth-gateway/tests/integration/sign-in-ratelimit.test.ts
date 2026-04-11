// Rapid sign-in attempts from the same source must trip the rate
// limiter (10/min by default in app.ts). This is the front line in
// front of the lockout counter.
import request from 'supertest';
import type { Express } from 'express';
import {
  describeIfDb,
  setupIntegration,
  teardownIntegration,
  truncateAll,
} from '../helpers/integration';
import { resetRateLimit } from '../../src/middlewares/rate-limit';

describeIfDb('sign-in rate limit', () => {
  let app: Express;

  beforeAll(async () => {
    app = await setupIntegration();
  });
  afterAll(async () => {
    await teardownIntegration();
  });
  beforeEach(async () => {
    await truncateAll();
    resetRateLimit();
  });

  it('returns 429 after 10 rapid attempts from the same IP', async () => {
    let last;
    for (let i = 0; i < 11; i++) {
      last = await request(app).post('/auth/sign-in').send({
        email: 'whoever@example.com',
        password: 'whatever',
        kind: 'staff',
      });
    }
    expect(last!.status).toBe(429);
    expect(last!.body.__type).toBe('TooManyRequestsException');
  });
});
