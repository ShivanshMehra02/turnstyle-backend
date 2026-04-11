// Mock counterparty for auth-gateway's /_internal/admin/users surface —
// failure variant. Two flavors:
//
//   - 'unavailable' (default) → 503 with `{ error: 'unavailable' }`.
//     Exercises the AuthGatewayError branch in
//     src/clients/auth-gateway-client.ts.
//   - 'connection-reset'      → req.socket.destroy() with no response.
//     Exercises the AuthGatewayUnavailable branch (TCP-level error).
//
// HMAC verification is intentionally NOT performed. The whole point of
// this mock is "the upstream is broken"; failing on auth would mask
// the transport-level path the test is trying to hit.
//
// Same env var rewriting and same `stop()` contract as the success
// variant — see auth-gateway.http.success.ts for the rationale.

import { createServer, ServerResponse, Server, IncomingMessage } from 'node:http';
import { AddressInfo } from 'node:net';

export type FailureMode = 'unavailable' | 'connection-reset';

export interface AuthGatewayMockFailure {
  port: number;
  url: string;
  /** Number of inbound requests received (regardless of how they were aborted). */
  callCount: number;
  setMode(mode: FailureMode): void;
  stop(): Promise<void>;
}

export interface AuthGatewayMockFailureOptions {
  mode?: FailureMode;
}

export async function startAuthGatewayMockFailure(
  opts: AuthGatewayMockFailureOptions = {},
): Promise<AuthGatewayMockFailure> {
  let mode: FailureMode = opts.mode ?? 'unavailable';
  let callCount = 0;

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    callCount++;
    // Drain the body so we don't leak sockets, but don't read it for
    // any purpose — failure mode by definition.
    req.resume();
    if (mode === 'connection-reset') {
      req.socket.destroy();
      return;
    }
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'unavailable' }));
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => resolve());
    server.on('error', reject);
  });
  const port = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;

  const previousUrl = process.env.AUTH_GATEWAY_URL;
  process.env.AUTH_GATEWAY_URL = url;

  return {
    port,
    url,
    get callCount() {
      return callCount;
    },
    setMode(next: FailureMode) {
      mode = next;
    },
    async stop() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (previousUrl === undefined) delete process.env.AUTH_GATEWAY_URL;
      else process.env.AUTH_GATEWAY_URL = previousUrl;
    },
  };
}
