// Reads the wiki API's pages one after the other, with paused retries under one shared time limit (feedback #559: the
// API answered 404 for a few seconds and two immediate tries both hit it). Pure: fetch, sleep and clock are injected.

/** Pause before the 2nd and 3rd attempt of a page. */
export const RETRY_PAUSES_MS = [2_000, 8_000];
/** All pages together, pauses included. With RSI_BUDGET_MS (70 s) this stays inside the worker's 150 s. */
export const PAGES_BUDGET_MS = 45_000;
/** Less time than this left: no further attempt. */
const MIN_ATTEMPT_MS = 1_000;

export type PageResult = { body: unknown } | { error: string };

export interface PageDeps {
  get: (url: string, timeoutMs: number) => Promise<unknown>;
  /** Longest single attempt; cut to what is left of the budget. */
  timeoutMs: number;
  sleep?: (ms: number) => Promise<unknown>;
  now?: () => number;
}

/** One result per url, in order: the body, or the error of the last attempt. */
export async function readPages(urls: string[], deps: PageDeps): Promise<PageResult[]> {
  const { get, timeoutMs, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = deps;
  const deadline = now() + PAGES_BUDGET_MS;
  const results: PageResult[] = [];
  for (const url of urls) {
    let result: PageResult = { error: 'not read, time limit for all pages reached' };
    for (let attempt = 0; attempt <= RETRY_PAUSES_MS.length; attempt++) {
      const pause = attempt ? RETRY_PAUSES_MS[attempt - 1] : 0;
      // A pause that leaves no time for the attempt after it is not worth waiting for.
      if (deadline - now() < pause + MIN_ATTEMPT_MS) break;
      if (pause) await sleep(pause);
      try {
        result = { body: await get(url, Math.min(timeoutMs, deadline - now())) };
        break;
      } catch (e) {
        result = { error: (e as Error).message };
      }
    }
    results.push(result);
  }
  return results;
}
