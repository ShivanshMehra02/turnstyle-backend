// bootstrapSigningKey must mint an ephemeral keypair when the env
// var is empty/garbage AND we're not in production. Without this,
// the container would fail to boot from a fresh `make up` because
// .env.example ships a placeholder PEM string.
//
// We mock JwksKey at the model layer so the test never touches a
// real database.

const created: Array<Record<string, unknown>> = [];

jest.mock('../../src/models/jwks-key.model', () => ({
  __esModule: true,
  default: {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn(async (row: Record<string, unknown>) => {
      created.push(row);
      return row;
    }),
  },
}));

describe('bootstrapSigningKey dev fallback', () => {
  beforeEach(() => {
    created.length = 0;
    jest.resetModules();
  });

  it('mints an ephemeral RSA key when JWT_PRIVATE_KEY_PEM is empty in dev', async () => {
    const prev = process.env.JWT_PRIVATE_KEY_PEM;
    process.env.JWT_PRIVATE_KEY_PEM = '';
    process.env.NODE_ENV = 'development';
    try {
      const { bootstrapSigningKey } = await import('../../src/lib/keys');
      await bootstrapSigningKey();
      expect(created.length).toBe(1);
      expect(String(created[0]!.private_pem)).toContain('BEGIN PRIVATE KEY');
      expect((created[0]!.public_jwk as Record<string, unknown>).alg).toBe('RS256');
    } finally {
      process.env.JWT_PRIVATE_KEY_PEM = prev;
    }
  });

  it('refuses to mint a fallback in production', async () => {
    const prev = process.env.JWT_PRIVATE_KEY_PEM;
    const prevEnv = process.env.NODE_ENV;
    process.env.JWT_PRIVATE_KEY_PEM = '';
    process.env.NODE_ENV = 'production';
    try {
      const { bootstrapSigningKey } = await import('../../src/lib/keys');
      await expect(bootstrapSigningKey()).rejects.toThrow(
        /JWT_PRIVATE_KEY_PEM is empty or malformed/,
      );
    } finally {
      process.env.JWT_PRIVATE_KEY_PEM = prev;
      process.env.NODE_ENV = prevEnv;
    }
  });
});
