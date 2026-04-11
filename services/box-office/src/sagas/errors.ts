// Saga-specific errors. Used by the orchestrator and the workers to
// classify failures into "retry me" vs "give up and file a ticket".

export class SagaTransitionError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "SagaTransitionError";
  }
}

export function isRetryable(err: unknown): boolean {
  if (err instanceof SagaTransitionError) return err.retryable;
  // gRPC status 14 = UNAVAILABLE, 4 = DEADLINE_EXCEEDED, 8 = RESOURCE_EXHAUSTED
  const code = (err as { code?: number })?.code;
  return code === 14 || code === 4 || code === 8;
}
