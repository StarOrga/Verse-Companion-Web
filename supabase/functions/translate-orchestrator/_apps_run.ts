// `app_translate` against the database and the Messages API (Deno only; the pure half is _apps.ts).
// Order matters for the money: kill switch, then the shared monthly cap with the request's upper bound,
// then the call, then the ledger row (before the results, so a failed write never hides a spend).

// deno-lint-ignore-file no-explicit-any
import { callClaude } from '../_shared/ai-ledger.ts';
import {
  appCostUsd, appEstimateUsd, appMaxTokens, appRequestParams, appSystem, appUserMessage, parseAppAnswer, parseAppRequest,
} from './_apps.ts';
import { billedModel } from './_cost.ts';
import { makeDb } from './_db.ts';
import { TranslateError } from './_errors.ts';
import { monthOf } from './_job.ts';
import type { GlossaryRow } from './_prompt.ts';

const NO_JOB = '00000000-0000-0000-0000-000000000000';
const CALL_TIMEOUT_MS = 110_000;

export async function appTranslate(admin: any, body: unknown, actor: string | null, apiKey: string) {
  const req = parseAppRequest(body);
  const set = await admin.from('translation_settings').select('enabled,monthly_cap_usd,rest_model').eq('id', 1).single();
  if (set.error) throw set.error;
  if (!set.data?.enabled) throw new TranslateError('translate.disabled');
  if (!apiKey) throw new TranslateError('translate.no_api_key');
  const model = String(set.data.rest_model || 'claude-sonnet-5-6');

  // Only the glossary terms that occur in this slice (the table is shared with the game strings).
  const gl = await admin.from('translation_glossary').select('source_term,target_term,category,origin,locked')
    .eq('lang', req.lang).limit(5000);
  if (gl.error) throw gl.error;
  const hay = req.items.map((i) => i.en.toLowerCase()).join('\n');
  const glossary = ((gl.data ?? []) as GlossaryRow[]).filter((g) => g.source_term && hay.includes(g.source_term.toLowerCase()));

  const system = appSystem(req.product, req.lang, glossary);
  const { user, masks } = appUserMessage(req.items);
  const maxTokens = appMaxTokens(req.items);
  const now = new Date();
  const month = monthOf(now);
  const committed = await makeDb(admin, () => now).monthCommitted(month, NO_JOB);
  if (committed + appEstimateUsd(model, system, user, maxTokens) > Number(set.data.monthly_cap_usd ?? 0)) {
    throw new TranslateError('translate.month_cap');
  }

  const res = await callClaude<{ content?: { type: string; text?: string }[]; usage?: any; model?: string }>(
    'translate-orchestrator', apiKey, appRequestParams(model, maxTokens, system, user), CALL_TIMEOUT_MS,
  );
  const usd = Math.round(appCostUsd(billedModel(res.model, model) ?? model, res.usage ?? {}) * 10_000) / 10_000;
  if (usd > 0) {
    const led = await admin.from('translation_ledger').insert({ job_id: null, kind: 'app', lang: req.lang, product: req.product, month, usd });
    if (led.error) throw led.error;
  }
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
