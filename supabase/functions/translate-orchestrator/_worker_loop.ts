// The loop of worker.ts and what it may print. Pure, so `node --test` covers it.

import { TranslateError } from './_errors.ts';
import type { TickResult } from './_machine.ts';

/** Ticks until no slice is due, the time is up or `stop` says so. A tick that moved nothing is repeated a few times. */
export async function drain(d: {
  tick(): Promise<TickResult>;
  pending(): Promise<boolean>;
  stop(): boolean;
  say(msg: string, data?: Record<string, unknown>): void;
  maxMs: number;
  now?(): number;
  sleep?(ms: number): Promise<void>;
}): Promise<{ ticks: number }> {
  const now = d.now ?? Date.now;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const t0 = now();
  let still = 0;
  let ticks = 0;
  while (!d.stop() && now() - t0 < d.maxMs) {
    const res = await d.tick();
    ticks++;
    for (const j of res.jobs) if (j.from !== j.to) d.say('job', { job: j.id, lang: j.lang, from: j.from, to: j.to });
    for (const p of res.passes) if (p.ran) d.say('pass', { pass: p.id, kind: p.kind, lang: p.lang, from: p.from, to: p.to });
    if (d.stop() || !(await d.pending())) break;
    const moved = res.heavy && (res.jobs.length > 0 || res.swept.length > 0 || res.learned.length > 0 || res.passes.some((p) => p.ran));
    still = moved ? 0 : still + 1;
    if (still > 5) break;
    if (!moved) await sleep(20_000); // the lock is held, or a stamp of a run that died has to grow old
  }
  return { ticks };
}

const PUBLIC = new Set(['job', 'pass', 'lang', 'from', 'to', 'kind', 'group', 'phase', 'status', 'ticks', 'paused', 'saved', 'dropped', 'dead', 'since']);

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
