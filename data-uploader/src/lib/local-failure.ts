/**
 * What failed on this PC before the server was asked: a file that is gone or
 * cannot be read, a drawing that cannot be made. Waiting for the server does not
 * help there, so the run counts as an attempt (`part-outcome`).
 */
export class LocalFailure extends Error {}

/** Runs a step that needs no network; whatever it throws is a local failure. */
export async function local<T>(step: () => T | Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (err) {
    throw new LocalFailure(err instanceof Error ? err.message : String(err));
  }
}

/** `{ damaged: true }` for a local failure, else nothing. Spread into a result. */
export function damageOf(cause: unknown): { damaged?: true } {
  return cause instanceof LocalFailure ? { damaged: true } : {};
}
