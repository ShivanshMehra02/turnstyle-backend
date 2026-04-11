// Loaded by jest before any test module. The env loader in
// src/config/env.ts validates at import time, so any required value
// has to be on process.env before the first import. Tests that need
// a real database additionally rely on AUTH_DATABASE_URL being set
// from outside (CI / a developer's shell); we leave that one alone
// so the integration suites can detect its absence and skip.
import { generateKeyPairSync } from 'node:crypto';

if (!process.env.INTERNAL_ADMIN_HMAC_SECRET) {
  process.env.INTERNAL_ADMIN_HMAC_SECRET = 'test-secret-test-secret-test-secret-12345';
}
if (!process.env.JWT_ISSUER) {
  process.env.JWT_ISSUER = 'https://auth.test.local';
}
if (!process.env.JWT_AUDIENCE) {
  process.env.JWT_AUDIENCE = 'turnstyle-test';
}
if (!process.env.EXPECTED_DATABASE_NAME) {
  process.env.EXPECTED_DATABASE_NAME = 'auth_gateway';
}
if (!process.env.JWT_PRIVATE_KEY_PEM) {
  // Generate a throwaway RSA key for the test process. Done here
  // (not in a fixture file) so we never accidentally commit a key.
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  process.env.JWT_PRIVATE_KEY_PEM = privateKey;
}
if (!process.env.AUTH_DATABASE_URL) {
  // Sentinel that lets env.parse() succeed even when no real DB is
  // available. Integration tests check `hasDbUrl` (a separate env
  // var, see tests/helpers/test-app.ts) before touching sequelize.
  process.env.AUTH_DATABASE_URL =
    process.env.AUTH_DATABASE_URL_REAL ?? 'postgres://placeholder/auth_gateway';
}
