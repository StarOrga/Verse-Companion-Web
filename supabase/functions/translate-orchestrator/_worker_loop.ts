// The loop of worker.ts and what it may print. Pure, so `node --test` covers it.

import { TranslateError } from './_errors.ts';
import type { TickResult } from './_machine.ts';

/** The cadence the state machine was built for: waits are asked and learning is resumed every ten minutes, slices in between. */
export const FULL_EVERY_MS = 10 * 60_000;
/** Pause after a step that ended in an error, doubled with every further one: five in a row end a job, so they must
 *  span minutes, not seconds. */
const ERROR_PAUSE_MS = 60_000;
const ERROR_PAUSE_MAX_MS = 8 * 60_000;
const IDLE_PAUSE_MS = 20_000;

/**
 * Ticks until no slice is due, the time is up or `stop` says so.
 *   full  asks the waiting batches and resumes learning; at the start and every ten minutes
 *   fast  slices only
 * `before` runs ahead of every full tick; a text it returns ends the loop.
 */
export async function drain(d: {
  tick(fast: boolean): Promise<TickResult>;
  before(): Promise<string | null>;
  pending(): Promise<boolean>;
  /** Steps that ended in an error since the last call. */
  errors(): number;
  stop(): boolean;
  say(msg: string, data?: Record<string, unknown>): void;
  maxMs: number;
  now?(): number;
  sleep?(ms: number): Promise<void>;
}): Promise<{ ticks: number; ended?: string }> {
  const now = d.now ?? Date.now;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const t0 = now();
  let lastFull = -Infinity;
  let still = 0;
  let wrong = 0;
  let ticks = 0;
  while (!d.stop() && now() - t0 < d.maxMs) {
    const full = now() - lastFull >= FULL_EVERY_MS;
    if (full) {
      const ended = await d.before();
      if (ended) return { ticks, ended };
      lastFull = now();
    }
    const res = await d.tick(!full);
    ticks++;
    for (const j of res.jobs) if (j.from !== j.to) d.say('job', { job: j.id, lang: j.lang, from: j.from, to: j.to });
    for (const p of res.passes) if (p.ran) d.say('pass', { pass: p.id, kind: p.kind, lang: p.lang, from: p.from, to: p.to });
    if (d.stop() || !(await d.pending())) break;
    if (d.errors()) {
      await sleep(Math.min(ERROR_PAUSE_MAX_MS, ERROR_PAUSE_MS * 2 ** wrong++));
      continue;
    }
    wrong = 0;
    // On a full tick the jobs that only wait are in the list too, so it proves nothing.
    const moved = res.heavy && (full ? res.jobs.some((j) => j.from !== j.to) : res.jobs.length > 0)
      || res.swept.length > 0 || res.learned.length > 0 || res.passes.some((p) => p.ran);
    still = moved ? 0 : still + 1;
    if (still > 5) break; // what is left waits for something: the next run takes it
    if (!moved && !full) await sleep(IDLE_PAUSE_MS);
  }
  return { ticks };
}

const PUBLIC = new Set(['job', 'pass', 'lang', 'from', 'to', 'kind', 'group', 'phase', 'status', 'ticks', 'ended', 'paused', 'saved', 'dropped', 'failed', 'dead', 'since']);

/** One log line for a public log: known fields only. An error shows its key or its HTTP status, never its message,
 *  which may quote a text. */
export function publicLine(msg: string, data: Record<string, unknown> = {}): string {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (PUBLIC.has(k)) out[k] = v;
    else if (k === 'error') out.error = errorClass(v);
  }
  return `translate-worker: ${msg}${Object.keys(out).length ? ' ' + JSON.stringify(out) : ''}`;
}

function errorClass(e: unknown): string {
  if (e instanceof TranslateError) return e.key;
  const text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  if (/^translate\.[a-z_]+$/.test(text)) return text;
  return /HTTP \d{3}/.exec(text)?.[0] ?? (/StorageShareError|today's share/.test(text) ? 'daily share used up' : /timed? ?out|timeout/i.test(text) ? 'timeout' : 'internal');
}
