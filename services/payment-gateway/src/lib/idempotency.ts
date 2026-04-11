// Idempotency-Key header parsing.
//
// Stripe-style: clients send `Idempotency-Key: <opaque>` and the server
// stores `(account_id, idempotency_key)` so a replay returns the
// original row. The actual lookup is in the route handler; this module
// owns header parsing + validation so the rules are unit-testable.
//
// Stripe documents Idempotency-Key as opaque, ≤ 255 characters. We
// follow that: anything missing, empty after trim, or longer than 255
// chars is treated as "no key" — same as if the client hadn't sent the
// header at all. The alternative (rejecting with 400) would surprise
// callers who only send the header in some code paths.

export const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

export function parseIdempotencyKey(
  header: string | null | undefined,
): string | null {
  if (header == null) return null;
  const trimmed = header.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) return null;
  return trimmed;
}
