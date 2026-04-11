// argon2id, OWASP-minimum parameters. The hash format is
// auth-gateway's concern only — identity-core sends plaintext over
// the HMAC-signed internal channel and auth-gateway hashes here. This
// keeps the hash format rotatable without coordinating with any other
// service.
import argon2 from 'argon2';

const ARGON2_OPTS: argon2.Options & { raw?: false } = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB — OWASP minimum
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON2_OPTS);
}

export async function verifyPassword(
  hash: string,
  plain: string,
): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    // argon2.verify throws on malformed hashes. Treat that the same
    // as a mismatch — never as a 500 — so a corrupted row doesn't
    // become an information leak about which accounts are broken.
    return false;
  }
}
