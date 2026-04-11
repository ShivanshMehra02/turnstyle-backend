// Express error mapper. Mirrors src/grpc/interceptors/error-mapper.ts so
// both surfaces return consistent error taxonomies — HTTP status codes
// on the REST side, gRPC status on the other. DomainError carries the
// canonical ErrorCode enum and this mapper translates it.

import type { Request, Response, NextFunction } from 'express';
import { DomainError, ErrorCode } from '@/lib/errors';
import logger from '@/lib/logger';

const codeToHttp: Record<number, number> = {
  [ErrorCode.INVALID_ARGUMENT]: 400,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.ALREADY_EXISTS]: 409,
  [ErrorCode.PERMISSION_DENIED]: 403,
  [ErrorCode.UNAUTHENTICATED]: 401,
  [ErrorCode.FAILED_PRECONDITION]: 409,
  [ErrorCode.INTERNAL]: 500,
  [ErrorCode.UNAVAILABLE]: 503,
  [ErrorCode.IDEMPOTENT_REPLAY]: 200,
  [ErrorCode.VERSION_CONFLICT]: 409,
  [ErrorCode.SYNC_VERSION_STALE]: 409,
  [ErrorCode.SYNC_PARENT_MISSING]: 409,
};

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof DomainError) {
    const status = codeToHttp[err.code] ?? 500;
    res.status(status).json({
      error: err.message,
      code: err.code,
      field: err.field,
    });
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  logger.error(
    { err: message, path: req.path, method: req.method, stack: (err as Error)?.stack },
    'unhandled http error',
  );
  res.status(500).json({ error: 'internal error' });
}

// Tiny wrapper so we can throw from async handlers and have the error
// middleware see them. Express 4 doesn't forward rejected promises by
// default.
export function asyncHandler<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  T extends (req: any, res: any, next: any) => Promise<unknown>,
>(handler: T): T {
  const wrapped = (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
  return wrapped as unknown as T;
}
