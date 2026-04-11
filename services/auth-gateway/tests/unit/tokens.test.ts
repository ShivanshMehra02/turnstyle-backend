// Sign an access token, verify it against the public JWK, and
// assert every claim that downstream services rely on. The model
// layer is mocked so we don't need a real DB; the keypair is
// generated in-memory and stuffed into the mock.
import { generateKeyPairSync } from 'node:crypto';
import { exportJWK, importPKCS8, importJWK, jwtVerify, type JWK } from 'jose';

const findOne = jest.fn();
jest.mock('../../src/models/jwks-key.model', () => ({
  __esModule: true,
  default: {
    findOne: (...args: unknown[]) => findOne(...args),
    create: jest.fn(),
  },
}));

describe('signAccessToken', () => {
  beforeEach(() => {
    findOne.mockReset();
  });

  it('produces a JWT with iss/aud/sub/cognito:groups/cognito:user_kind/token_use/exp/iat/kid and NO tenant_id', async () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const importedPrivate = await importPKCS8(privateKey, 'RS256');
    const fullJwk = (await exportJWK(importedPrivate)) as unknown as Record<
      string,
      unknown
    >;
    delete fullJwk.d;
    delete fullJwk.p;
    delete fullJwk.q;
    delete fullJwk.dp;
    delete fullJwk.dq;
    delete fullJwk.qi;
    fullJwk.kid = 'test-kid-1';
    fullJwk.alg = 'RS256';
    fullJwk.use = 'sig';

    findOne.mockResolvedValue({
      kid: 'test-kid-1',
      alg: 'RS256',
      private_pem: privateKey,
      public_jwk: fullJwk,
      status: 'active',
    });

    // Reset the in-module cache so the mocked findOne actually runs.
    const keys = await import('../../src/lib/keys');
    keys.clearActiveKeyCache();

    const { signAccessToken } = await import('../../src/lib/tokens');
    const { token } = await signAccessToken({
      sub: '11111111-1111-1111-1111-111111111111',
      groups: ['tenant:abc:admin'],
      kind: 'staff',
    });

    const publicKey = await importJWK(fullJwk as unknown as JWK, 'RS256');
    const { payload, protectedHeader } = await jwtVerify(token, publicKey, {
      issuer: process.env.JWT_ISSUER,
      audience: process.env.JWT_AUDIENCE,
    });

    expect(protectedHeader.kid).toBe('test-kid-1');
    expect(protectedHeader.alg).toBe('RS256');
    expect(payload.iss).toBe(process.env.JWT_ISSUER);
    expect(payload.aud).toBe(process.env.JWT_AUDIENCE);
    expect(payload.sub).toBe('11111111-1111-1111-1111-111111111111');
    expect(payload.token_use).toBe('access');
    expect(payload['cognito:groups']).toEqual(['tenant:abc:admin']);
    expect(payload['cognito:user_kind']).toBe('staff');
    expect(payload.iat).toEqual(expect.any(Number));
    expect(payload.exp).toEqual(expect.any(Number));
    // Vendor boundary: there is no tenant_id in the token. Tenant
    // membership rides on cognito:groups; identity-core resolves it.
    expect(payload.tenant_id).toBeUndefined();
  });
});
