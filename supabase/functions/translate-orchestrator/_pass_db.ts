// Postgres adapter of the passes (table `translation_passes`, migration 20261117150000).
// Runs with the service-role client; RLS is bypassed, auth happens in index.ts.

import type { Pass, PassDb, PassRequest } from './_pass.ts';
import { TOKEN_WINDOW_MS } from './_pass.ts';
import { learnStep } from './_learn_pass.ts';
import { overlayStep } from './_overlay.ts';
import type { PassKind, PassStep } from './_pass.ts';
import { seedStep } from './_seed_pass.ts';

// deno-lint-ignore no-explicit-any
type Client = any;

/** The step of every pass kind (the tick hands this to `advancePass`). */
export const PASS_STEPS: Record<PassKind, PassStep> = { learn: learnStep, seed: seedStep, overlay: overlayStep };

function fail(e: { message?: string; code?: string } | null): never {
  // The SQLSTATE / PostgREST code travels on, so index.ts can tell a transient fault (_transient.ts).
  throw Object.assign(new Error(e?.message ?? 'db error'), { code: e?.code });
}

export function makePassDb(sb: Client, now: () => Date): PassDb {
  const T = 'translation_passes';
  const insert = (req: PassRequest) =>
    sb.from(T).insert({
      kind: req.kind, lang: req.lang, source_id: req.source_id ?? null, reason: req.reason, state: req.state ?? {},
      token: req.token ?? null,
    }).select('*').maybeSingle();
  return {
    async listOpen() {
      const { data, error } = await sb.from(T).select('*').eq('status', 'open').order('created_at');
      if (error) fail(error);
      return (data ?? []) as Pass[];
    },
    async get(id) {
      const { data, error } = await sb.from(T).select('*').eq('id', id).maybeSingle();
      if (error) fail(error);
      return (data as Pass | null) ?? null;
    },
    async cas(pass, patch) {
      const { data, error } = await sb.from(T)
        .update({ ...patch, updated_at: now().toISOString() })
        .eq('id', pass.id).eq('status', pass.status).eq('updated_at', pass.updated_at)
        .select('*').maybeSingle();
      if (error) fail(error);
      return (data as Pass | null) ?? null;
    },
    async open(req) {
      if (req.token) {
        // The asker asks a second time (its slice was killed after the first): the pass it ordered stands,
        // also when it has ended meanwhile.
        const since = new Date(now().getTime() - TOKEN_WINDOW_MS).toISOString();
        const asked = sb.from(T).select('*').eq('kind', req.kind).eq('lang', req.lang).eq('token', req.token).gte('created_at', since);
        const mine = await (req.source_id ? asked.eq('source_id', req.source_id) : asked.is('source_id', null))
          .order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (mine.error) fail(mine.error);
        if (mine.data) return mine.data as Pass;
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        const ins = await insert(req);
        if (!ins.error && ins.data) return ins.data as Pass;
        // 23505 on translation_passes_one_open: one is running. It is told to run once more; `updated_at`
        // stays as it is, so the slice in flight keeps its compare-and-set.
        if (ins.error && ins.error.code !== '23505') fail(ins.error);
        const open = (q: Client) => {
          const o = q.eq('kind', req.kind).eq('lang', req.lang).eq('status', 'open');
          return req.source_id ? o.eq('source_id', req.source_id) : o.is('source_id', null);
        };
        if (req.token) {
          // The asker asks a second time (its slice was killed after the first): the pass it opened stands.
          const mine = await open(sb.from(T).select('*')).eq('token', req.token).maybeSingle();
          if (mine.error) fail(mine.error);
          if (mine.data) return mine.data as Pass;
        }
        const { data, error } = await open(sb.from(T).update({ again: true, next_state: req.state ?? {} })).select('*').maybeSingle();
        if (error) fail(error);
        if (data) return data as Pass;
        // It ended between the two statements: insert again.
      }
      throw new Error('translate pass could not be opened');
    },
  };
}
