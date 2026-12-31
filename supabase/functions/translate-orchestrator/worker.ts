// The translation work outside the edge function, for the time after R2 (storage.md § Backblaze B2).
//
//   deno run --allow-net --allow-env worker.ts        .github/workflows/translate-worker.yml, hourly
//
// Same state machine, same job rows, locks, caps and approvals as the edge function's tick; only the files come
// through _pack_store.ts. The edge function keeps the admin's actions and the provider's key (_llm_proxy.ts) and
// answers a tick with `moved: 'worker'` while its storage is B2.
//
// One worker at a time (the workflow's concurrency group): the file listing is taken once per run.
// THE LOG IS PUBLIC: counts, ids and phases only, never a text, a key or the message of an unknown error.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { deleteObject, getObject, listBucket, putObject, r2FromEnv, writeRefusal } from '../ingest-skins/_r2.ts';
import { storageBook } from '../ingest-skins/_storage-book.ts';
import { makeDeps } from './_deps.ts';
import { isPause } from './_errors.ts';
import { remoteLlm } from './_llm_proxy.ts';
import { tickAll } from './_machine.ts';
import { packStore } from './_pack_store.ts';
import type { Remote } from './_pack_store.ts';
import { drain, publicLine } from './_worker_loop.ts';

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const say = (msg: string, data?: Record<string, unknown>) => console.log(publicLine(msg, data));
const MAX_OBJECT = 128 * 1024 * 1024;
const RUN_MS = 45 * 60_000;

const url = env('SUPABASE_URL');
const key = env('SUPABASE_SERVICE_ROLE_KEY');
const cfg = r2FromEnv((k) => Deno.env.get(k), 'translate');
if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
if (!cfg?.book) {
  say('no Backblaze key set: the edge function still does this work');
  Deno.exit(0);
}

const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
let paused = false;
const guard = async <T>(p: Promise<T>): Promise<T> => {
  try {
    return await p;
  } catch (e) {
    if (isPause(e)) paused = true;
    throw e;
  }
};
const remote: Remote = {
  get: (k) => guard(getObject(cfg, k, MAX_OBJECT)).catch((e) => {
    if (/HTTP 404$/.test((e as Error).message)) return null;
    throw e;
  }),
  put: (k, body) => putObject(cfg, k, body, typeof body === 'string' ? 'application/json' : 'application/gzip'),
  delete: (k) => deleteObject(cfg, k),
  list: (prefix) => guard(listBucket(cfg, prefix)),
};
const megabytes = storageBook(url, key, 'translate-mb');
const store = packStore(remote, { onRestore: (bytes) => guard(megabytes.spend('b', Math.ceil(bytes / 1e6))) });
const deps = makeDeps(admin, store, remoteLlm(`${url}/functions/v1/translate-orchestrator`, key), {
  ghToken: env('GITHUB_TOKEN') || undefined,
  log: say,
});

const refusal = await writeRefusal(cfg);
if (refusal) {
  say('storage refuses writes', { status: refusal.code });
  Deno.exit(1);
}
let failed = false;
try {
  const { ticks } = await drain({
    tick: () => tickAll(deps, { sliceBudgetMs: 20_000, budgetMs: 60_000 }),
    pending: async () => {
      const { data, error } = await admin.rpc('translation_work_pending');
      if (error) throw new Error('translation_work_pending failed');
      return data === true;
    },
    stop: () => paused,
    say,
    maxMs: RUN_MS,
  });
  say('done', { ticks, paused });
} catch (e) {
  failed = true;
  say('stopped', { error: e });
}
say('packs', await store.save());
if (failed) Deno.exit(1);
