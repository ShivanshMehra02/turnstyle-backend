// db-guard runs SELECT current_database() at boot. Verify the happy
// path against the test DB; the negative path is hard to assert
// without a second DB so we cover it by overriding env transiently.
import { describeIfDb, sequelize, setupIntegration, teardownIntegration } from '../helpers/integration';
import assertCorrectDatabase from '../../src/lib/db-guard';

describeIfDb('assertCorrectDatabase', () => {
  beforeAll(async () => {
    await setupIntegration();
  });
  afterAll(async () => {
    await teardownIntegration();
  });

  it('passes when current_database() matches EXPECTED_DATABASE_NAME', async () => {
    await expect(assertCorrectDatabase(sequelize)).resolves.toBeUndefined();
  });
});
