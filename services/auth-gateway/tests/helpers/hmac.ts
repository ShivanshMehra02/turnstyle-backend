// Mirror of the signing logic in
// services/identity-core/src/clients/auth-gateway-client.ts. Tests use
// this to construct valid X-Turnstyle-Auth headers without depending
// on the identity-core source tree.
import { createHmac } from 'node:crypto';

export function signHmac(
  rawBody: string,
  secret: string,
  ts?: number,
): { header: string; timestamp: number } {
  const timestamp = ts ?? Math.floor(Date.now() / 1000);
  const mac = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return { header: `${timestamp}.${mac}`, timestamp };
}
