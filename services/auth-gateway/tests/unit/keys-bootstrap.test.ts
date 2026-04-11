// bootstrapSigningKey must be idempotent: a second call when an
// active row already exists must not insert a new key. The
// integration suite covers this end-to-end against a real DB; this
// is the fast unit-level guard.
const findOne = jest.fn();
const create = jest.fn(async (row: Record<string, unknown>) => row);

jest.mock('../../src/models/jwks-key.model', () => ({
  __esModule: true,
  default: { findOne, create },
}));

describe('bootstrapSigningKey idempotency', () => {
  beforeEach(() => {
    findOne.mockReset();
    create.mockReset();
  });

  it('inserts on first call, no-ops on subsequent calls', async () => {
    process.env.JWT_PRIVATE_KEY_PEM = '';
    process.env.NODE_ENV = 'development';

    findOne
      .mockResolvedValueOnce(null) // first call: nothing there
      .mockResolvedValue({ kid: 'preexisting' }); // subsequent: already there

    const { bootstrapSigningKey } = await import('../../src/lib/keys');
    await bootstrapSigningKey();
    await bootstrapSigningKey();
    await bootstrapSigningKey();

    expect(create).toHaveBeenCalledTimes(1);
  });
});
