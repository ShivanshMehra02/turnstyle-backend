// Tiny in-memory rate limiter. Keyed by `${route}:${ip}`. We use this
// on /sign-in and /password/reset/request — both endpoints that
// attackers will hammer with guesses.
//
// In prod this would be Redis-backed (so multiple replicas share the
// counter and a restart doesn't reset the window). For the interview
// footprint, in-memory is fine: one replica, short windows, and the
// limiter is a defence-in-depth layer behind the lockout counter on
// `users.failed_attempts`. Kept deliberately small so that whoever
// reads this in an interview can grok it in thirty seconds.
import type { NextFunction, Request, Response } from 'express';
import { TooManyRequests } from '../lib/errors';

interface Bucket {
  count: number;
  resetAt: number;
}

interface Options {
  windowMs: number;
  max: number;
  // A label so /sign-in and /password/reset don't share the same
  // bucket for the same IP.
  key: string;
}

const buckets = new Map<string, Bucket>();

export function rateLimit(opts: Options) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const k = `${opts.key}:${ip}`;
    const now = Date.now();
    const existing = buckets.get(k);
    if (!existing || existing.resetAt <= now) {
      buckets.set(k, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }
    existing.count += 1;
    if (existing.count > opts.max) {
      return next(TooManyRequests('Too many requests.'));
    }
    next();
  };
}

// Test seam — clear all buckets between integration tests so a
// hammering test doesn't bleed into the next one.
export function resetRateLimit(): void {
  buckets.clear();
}
