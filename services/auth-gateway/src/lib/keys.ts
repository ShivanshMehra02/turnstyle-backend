// Signing-key bootstrap and JWKS lookup.
//
// On first boot, if no `jwks_keys` row with status='active' exists, we
// derive a public JWK from the env JWT_PRIVATE_KEY_PEM (PKCS8) and
// insert a fresh row. After that the table is the runtime source of
// truth: rotation is "insert a new active row, mark the old one
// previous". The env key is only the bootstrap secret.
//
// We cache the active key in memory because every signed token reads
// it. The cache is invalidated by clearActiveKeyCache() (used in
// tests; rotation in prod would also call it).
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { exportJWK, importPKCS8 } from 'jose';
import env from '../config/env';
import logger from './logger';
import JwksKey from '../models/jwks-key.model';

export interface ActiveSigningKey {
  kid: string;
  alg: string;
  privatePem: string;
}

let cached: ActiveSigningKey | null = null;

export function clearActiveKeyCache(): void {
  cached = null;
}

// Resolve a usable PKCS8 PEM. In production we strictly require the
// env var to parse — a bad PEM is a config error and the service must
// refuse to start. In dev (and in any non-production env) we tolerate
// an empty or unparseable env value by minting a fresh RSA-2048
// keypair in-process so that `make dev` from a cold stack just works
// without anyone hand-rolling a PEM into .env. The fallback is logged
// loudly so nobody mistakes it for the prod path.
function resolveBootstrapPem(): string {
  const raw = env.JWT_PRIVATE_KEY_PEM ?? '';
  const looksLikePem =
    raw.includes('-----BEGIN') && raw.includes('PRIVATE KEY-----');
  if (looksLikePem) return raw;
  if (env.NODE_ENV === 'production') {
    throw new Error(
      '[auth-gateway] JWT_PRIVATE_KEY_PEM is empty or malformed in ' +
        'production. Refusing to mint a fallback key. Set the env var to ' +
        'a real PKCS8 PEM.',
    );
  }
  logger.warn(
    { env: env.NODE_ENV },
    '[auth-gateway] JWT_PRIVATE_KEY_PEM missing/invalid; generating an ' +
      'EPHEMERAL dev keypair. NEVER expect this in production.',
  );
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  return privateKey;
}

export async function bootstrapSigningKey(): Promise<void> {
  const existing = await JwksKey.findOne({ where: { status: 'active' } });
  if (existing) return;

  const alg = 'RS256';
  const pem = resolveBootstrapPem();
  const privateKey = await importPKCS8(pem, alg, {
    extractable: true,
  });
  const fullJwk = (await exportJWK(privateKey)) as unknown as Record<
    string,
    unknown
  >;
  // Strip the private components — public JWK only goes in the table.
  delete fullJwk.d;
  delete fullJwk.p;
  delete fullJwk.q;
  delete fullJwk.dp;
  delete fullJwk.dq;
  delete fullJwk.qi;

  const kid = randomUUID();
  fullJwk.kid = kid;
  fullJwk.alg = alg;
  fullJwk.use = 'sig';

  await JwksKey.create({
    kid,
    alg,
    use: 'sig',
    private_pem: pem,
    public_jwk: fullJwk,
    status: 'active',
  });
}

export async function getActiveSigningKey(): Promise<ActiveSigningKey> {
  if (cached) return cached;
  const row = await JwksKey.findOne({ where: { status: 'active' } });
  if (!row) {
    throw new Error('[auth-gateway] no active signing key in jwks_keys');
  }
  cached = { kid: row.kid, alg: row.alg, privatePem: row.private_pem };
  return cached;
}

export async function getJwksResponse(): Promise<{
  keys: Record<string, unknown>[];
}> {
  const rows = await JwksKey.findAll({
    where: { status: ['active', 'previous'] as never },
  });
  return { keys: rows.map((r) => r.public_jwk) };
}
