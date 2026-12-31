// Repeats a PostgREST read that was refused with `JWT issued at future`: the clocks inside Supabase differ
// slightly, so the same token is valid seconds later. Every other error comes back at once.
// Matched on the message: its code PGRST303 also covers an expired token, which no wait heals.

const CLOCK_SKEW_MESSAGE = 'JWT issued at future';
const DELAYS_MS: readonly number[] = [2_000, 5_000];

export interface QueryResult {
  // An untyped client gives no row type to infer; its rows stay `any`, as without the helper.
  // deno-lint-ignore no-explicit-any
  data: any;
  error: { message: string } | null;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** `build` makes the query anew per attempt: a supabase-js builder is good for one request. */
export async function retryClockSkew<T extends QueryResult>(
  build: () => PromiseLike<T>,
  sleep: (ms: number) => Promise<void> = wait,
): Promise<T> {
  let result = await build();
  for (const ms of DELAYS_MS) {
    if (result.error?.message !== CLOCK_SKEW_MESSAGE) break;
    await sleep(ms);
    result = await build();
  }
  return result;
}
