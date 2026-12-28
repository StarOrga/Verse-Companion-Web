/**
 * Which answers of the server are final. A 5xx, a rate limit, a time-out or a
 * sign-in that ran out passes; any other 4xx says that the request itself is
 * wrong, and the same request gets the same answer next time. So does a 501: the
 * server is not set up for it (`r2_required`).
 */

const MAY_PASS: ReadonlySet<number> = new Set([401, 403, 408, 429]);

export function isRefusal(status: number | undefined): boolean {
  return status === 501 || (status !== undefined && status >= 400 && status < 500 && !MAY_PASS.has(status));
}

/** A failed reply that keeps its status, for callers that only see what was thrown. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number | undefined,
  ) {
    super(message);
  }
}

/** `{ refused: true }` when the failure was a final answer, else nothing. Spread into a result. */
export function refusalOf(cause: unknown): { refused?: true } {
  const status = (cause as { status?: unknown } | null | undefined)?.status;
  return typeof status === 'number' && isRefusal(status) ? { refused: true } : {};
}
