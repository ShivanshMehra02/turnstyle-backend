// Express error middleware. Translates AuthError into Cognito-shaped
// JSON; everything else becomes a generic 500 InternalErrorException
// with the original error swallowed (logged at error level via pino).
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AuthError } from '../lib/errors';
import logger from '../lib/logger';

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AuthError) {
    res.status(err.httpStatus).json(err.toBody());
    return;
  }
  logger.error({ err }, '[auth-gateway] unhandled error');
  res.status(500).json({
    __type: 'InternalErrorException',
    message: 'Internal error.',
  });
};

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({
    __type: 'InvalidParameterException',
    message: 'Not found.',
  });
};
