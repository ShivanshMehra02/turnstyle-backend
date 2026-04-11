import { hashPassword, verifyPassword } from '../../src/lib/passwords';

describe('passwords', () => {
  it('round-trips a known password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(
      true,
    );
  });

  it('rejects the wrong password', async () => {
    const hash = await hashPassword('one');
    expect(await verifyPassword(hash, 'two')).toBe(false);
  });

  it('returns false (not throws) on a malformed hash', async () => {
    expect(await verifyPassword('not-a-hash', 'whatever')).toBe(false);
  });
});
