import { mintResetToken, RESET_TOKEN_TTL_SECONDS } from '../../src/lib/reset-tokens';
import { sha256Hex } from '../../src/lib/tokens';

describe('mintResetToken', () => {
  it('produces a base64url plaintext and matching sha256 hash', () => {
    const t = mintResetToken();
    expect(t.plaintext).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(t.hash).toBe(sha256Hex(t.plaintext));
  });

  it('sets expiry roughly RESET_TOKEN_TTL_SECONDS into the future', () => {
    const before = Date.now();
    const t = mintResetToken();
    const delta = (t.expiresAt.getTime() - before) / 1000;
    expect(delta).toBeGreaterThanOrEqual(RESET_TOKEN_TTL_SECONDS - 5);
    expect(delta).toBeLessThanOrEqual(RESET_TOKEN_TTL_SECONDS + 5);
  });

  it('produces different tokens on each call', () => {
    const a = mintResetToken();
    const b = mintResetToken();
    expect(a.plaintext).not.toBe(b.plaintext);
  });
});
