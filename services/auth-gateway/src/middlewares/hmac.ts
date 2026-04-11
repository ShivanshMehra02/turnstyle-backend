// HMAC middleware for the /_internal/admin REST surface.
//
// Wire format: `X-Turnstyle-Auth: {timestamp}.{hmac_sha256_hex}`
// where the MAC is computed over `${timestamp}.${raw_body}` using the
// shared INTERNAL_ADMIN_HMAC_SECRET. Skew window is 60 seconds.
//
// CRITICAL: this depends on the *raw* request body bytes, not the
// JSON-parsed object. Express's body parser must be installed with a
// `verify` callback that captures req.rawBody — see src/app.ts. Get
// raw-body capture wrong and the HMAC silently never matches.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import env from '../config/env';
import logger from '../lib/logger';

const SKEW_SECONDS = 60;

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

function reject(res: Parameters<RequestHandler>[1], reason: string) {
  logger.warn({ reason }, '[auth-gateway] internal admin auth rejected');
  res.status(401).json({
    __type: 'NotAuthorizedException',
    message: 'Internal admin authentication failed.',
  });
}

export const requireHmac: RequestHandler = (req, res, next) => {
  const header = req.header('x-turnstyle-auth');
  if (!header) return reject(res, 'missing header');

  const dot = header.indexOf('.');
  if (dot < 0) return reject(res, 'malformed header');
  const tsStr = header.slice(0, dot);
  const macHex = header.slice(dot + 1);

  const ts = Number(tsStr);
  if (!Number.isFinite(ts)) return reject(res, 'malformed timestamp');
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > SKEW_SECONDS) return reject(res, 'stale timestamp');

  const raw = (req as RawBodyRequest).rawBody ?? Buffer.alloc(0);
  const expected = createHmac('sha256', env.INTERNAL_ADMIN_HMAC_SECRET)
    .update(`${tsStr}.`)
    .update(raw)
    .digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(macHex, 'hex');
  } catch {
    return reject(res, 'malformed mac');
  }
  if (provided.length !== expected.length) return reject(res, 'mac length');
  if (!timingSafeEqual(provided, expected)) return reject(res, 'mac mismatch');

  next();
};
