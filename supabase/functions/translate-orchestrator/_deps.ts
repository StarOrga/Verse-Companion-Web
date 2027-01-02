// What the state machine works with, wired once for both hosts: the edge function (index.ts) and the worker (worker.ts).

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { writeAlerts } from './_alerts.ts';
import { makeDb } from './_db.ts';
import type { Store } from './_io.ts';
import type { Deps, Llm } from './_job.ts';
import { makeLearnDb } from './_learn_db.ts';
import { makePassDb, PASS_STEPS } from './_pass_db.ts';
import { makeSourceDb } from './_sources.ts';

// The heavy-work lock (lock_claim / lock_release). It is given back when the request has done its slices; the
// time to live only frees it after a request that was killed, so it is as long as the platform lets a request live.
const HEAVY_LOCK = 'translate-orchestrator:heavy';
const HEAVY_LOCK_TTL = '150 seconds';

export function makeDeps(
  // deno-lint-ignore no-explicit-any
  admin: SupabaseClient<any, any, any>,
  store: Store,
  llm: Llm | null,
  opts: { ghToken?: string; log: Deps['log'] },
): Deps {
  const now = () => new Date();
  return {
    db: makeDb(admin, now),
    store,
    llm,
    now,
    log: opts.log,
    learn: makeLearnDb(admin, now),
    alerts: async (lang, buildId, rows) => {
      await writeAlerts(admin, lang, buildId, rows);
    },
    passes: makePassDb(admin, now),
    passSteps: PASS_STEPS,
    sources: makeSourceDb(admin, { ghToken: opts.ghToken }),
    lock: {
      // Fails closed: when the rpc errors nobody slices (a slice that runs twice at once is worse than one that waits).
      claim: async () => {
        const { data, error } = await admin.rpc('lock_claim', { p_name: HEAVY_LOCK, p_ttl: HEAVY_LOCK_TTL });
        if (error) opts.log('lock_claim failed', { error: error.message });
        return typeof data === 'string' && data ? data : null;
      },
      release: async (token) => {
        const { error } = await admin.rpc('lock_release', { p_name: HEAVY_LOCK, p_token: token });
        if (error) opts.log('lock_release failed', { error: error.message });
      },
    },
  };
}
