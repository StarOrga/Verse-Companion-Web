// `app_translate` against the database and the Messages API (the pure half is _apps.ts; index.ts hands in
// `callClaude`, so this file runs under node --test too).
// Order matters for the money: kill switch, then the shared monthly cap with the request's upper bound,
// then the call, then the ledger row, then the results.
// The ledger row comes first so that results never stand without their spend. It can still fail after the
// money is gone: it is written a second time under the same `ref` (never booked twice), and when that fails
// too the request fails, no result is stored, and the cap does not know this spend. What is left of it then
// is the call's row in `ai_calls` (callClaude) and the log line below.

// deno-lint-ignore-file no-explicit-any
import {
  appCostUsd, appEstimateUsd, appMaxTokens, appRequestParams, appSystem, appUserMessage, parseAppAnswer, parseAppRequest,
} from './_apps.ts';
import { DEFAULT_REST_MODEL } from './_chunk.ts';
import { billedModel } from './_cost.ts';
import { makeDb } from './_db.ts';
import { TranslateError } from './_errors.ts';
import { monthOf } from './_job.ts';
import { selectAll } from './_page.ts';
import type { GlossaryRow } from './_prompt.ts';

const NO_JOB = '00000000-0000-0000-0000-000000000000';
const CALL_TIMEOUT_MS = 110_000;

interface AppAnswer {
  content?: { type: string; text?: string }[];
  usage?: any;
  model?: string;
  stop_reason?: string | null;
}
/** `callClaude` of _shared/ai-ledger.ts, bound to this answer. */
export type AppCall = (fn: string, apiKey: string, payload: { model: string } & Record<string, unknown>, timeoutMs: number) => Promise<AppAnswer>;

/** Books one spend; a failed insert is repeated once. 23505 on the ref: the first one had arrived after all. */
async function bookSpend(admin: any, row: { usd: number } & Record<string, unknown>): Promise<void> {
  const entry = { ...row, ref: `app:${crypto.randomUUID()}` };
  let error: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    ({ error } = await admin.from('translation_ledger').insert(entry));
    if (!error || error.code === '23505') return;
  }
  console.error('translate-orchestrator: app spend not booked', JSON.stringify({ ref: entry.ref, usd: row.usd, code: error.code }));
  throw error;
}

export async function appTranslate(admin: any, body: unknown, actor: string | null, apiKey: string, call: AppCall) {
  const req = parseAppRequest(body);
  const set = await admin.from('translation_settings').select('enabled,monthly_cap_usd,rest_model').eq('id', 1).single();
  if (set.error) throw set.error;
  if (!set.data?.enabled) throw new TranslateError('translate.disabled');
  if (!apiKey) throw new TranslateError('translate.no_api_key');
  const model = String(set.data.rest_model || DEFAULT_REST_MODEL);

  // Only the glossary terms that occur in this slice (the table is shared with the game strings).
  const terms = await selectAll<GlossaryRow>((from, to) =>
    admin.from('translation_glossary').select('source_term,target_term,category,origin,locked')
      .eq('lang', req.lang).order('id').range(from, to));
  const hay = req.items.map((i) => i.en.toLowerCase()).join('\n');
  const glossary = terms.filter((g) => g.source_term && hay.includes(g.source_term.toLowerCase()));

  const system = appSystem(req.product, req.lang, glossary);
  const { user, masks } = appUserMessage(req.items);
  const maxTokens = appMaxTokens(req.items);
  const now = new Date();
  const month = monthOf(now);
  const committed = await makeDb(admin, () => now).monthCommitted(month, NO_JOB);
  if (committed + appEstimateUsd(model, system, user, maxTokens) > Number(set.data.monthly_cap_usd ?? 0)) {
    throw new TranslateError('translate.month_cap');
  }

  const res = await call(
    'translate-orchestrator', apiKey, appRequestParams(model, maxTokens, system, user), CALL_TIMEOUT_MS,
  );
  const usd = Math.round(appCostUsd(billedModel(res.model, model) ?? model, res.usage ?? {}) * 10_000) / 10_000;
  if (usd > 0) {
    await bookSpend(admin, { job_id: null, kind: 'app', lang: req.lang, product: req.product, month, usd });
  }
  // Cut off at max_tokens the JSON is broken: paid and booked, but no per-string rejection.
  if (res.stop_reason === 'max_tokens') throw new TranslateError('translate.answer_truncated');
  const text = (res.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
  const out = parseAppAnswer(text, req.items, masks);
  if (out.accepted.length) {
    const at = new Date().toISOString();
    const up = await admin.from('app_translations').upsert(
      out.accepted.map((a) => ({
        product: req.product, lang: req.lang, key: a.k, source_en: a.en, text: a.text, origin: 'ai', updated_at: at, updated_by: actor,
      })),
      { onConflict: 'product,lang,key' },
    );
    if (up.error) throw up.error;
  }
  return { product: req.product, lang: req.lang, accepted: out.accepted.length, rejected: out.rejected, usd };
}
