// Wraps gRPC handlers so thrown DomainErrors become structured gRPC errors
// and unknown exceptions become INTERNAL with a generic message. Also
// surfaces the IDEMPOTENT_REPLAY signal in trailing metadata when a handler
// completes a replay.

import * as grpc from '@grpc/grpc-js';
import { DomainError, ErrorCode } from '@/lib/errors';
import logger from '@/lib/logger';

type Handler<TReq, TRes> = (
  call: grpc.ServerUnaryCall<TReq, TRes>,
) => Promise<{ response: TRes; replayed?: boolean }>;

export function wrap<TReq, TRes>(
  name: string,
  handler: Handler<TReq, TRes>,
): grpc.handleUnaryCall<TReq, TRes> {
  return (call, callback) => {
    handler(call)
      .then(({ response, replayed }) => {
        const trailers = new grpc.Metadata();
        if (replayed) {
          trailers.set('x-turnstyle-error-code', String(ErrorCode.IDEMPOTENT_REPLAY));
          trailers.set('x-turnstyle-replay', 'true');
        }
        callback(null, response, trailers);
      })
      .catch((err: unknown) => {
        if (err instanceof DomainError) {
          const trailers = new grpc.Metadata();
          trailers.set('x-turnstyle-error-code', String(err.code));
          if (err.field) trailers.set('x-turnstyle-error-field', err.field);
          callback(
            {
              code: err.toGrpcStatus(),
              details: err.message,
              metadata: trailers,
            } as grpc.ServiceError,
            null,
          );
          return;
        }
        logger.error({ rpc: name, err: (err as Error).message }, 'unhandled rpc error');
        callback({
          code: grpc.status.INTERNAL,
          details: 'internal error',
        } as grpc.ServiceError);
      });
  };
}
