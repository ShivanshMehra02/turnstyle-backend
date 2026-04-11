/*
 * Polling primitive. Most of the e2e suite is "do a thing, then wait
 * for the chain to settle, then assert". Sleep-based waits are
 * brittle; this poll-with-deadline is the only sanctioned wait.
 */

export interface WaitOptions {
  timeoutMs?: number;
  intervalMs?: number;
  description?: string;
}

export async function waitFor<T>(
  predicate: () => Promise<T | null | undefined | false>,
  opts: WaitOptions = {},
): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const intervalMs = opts.intervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;

  while (Date.now() < deadline) {
    try {
      const result = await predicate();
      if (result) return result as T;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }

  throw new Error(
    `waitFor timed out after ${timeoutMs}ms: ${opts.description ?? 'no description'}` +
      (lastErr ? ` (last error: ${String(lastErr)})` : ''),
  );
}
