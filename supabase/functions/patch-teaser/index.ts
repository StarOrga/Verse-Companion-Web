// patch-teaser - a short AI headline (<= 44 chars, DE + EN) per patch version.
//
//   POST { sweep: true }                      daily cron (pg_cron, publishable key) or any caller
//   POST { version, slug, force? }            one version; SERVICE ROLE ONLY (Bearer service key)
//   -> { ok, status | results }   status: "generated" | "exists" | "no_note" | "no_key" | "model_failed"
//
// Sweep: takes the versions currently in a channel (patch_versions + running
// patch_channel_builds), finds each one's patch-note thread on Spectrum forum
// 190048 and generates ONLY for versions with no patch_teasers row. Safe to call
// openly: it cannot force or pick a version, spends at most SWEEP_MAX model
// calls per call, and a version attempted within RETRY_COOLDOWN_MS (success or
// not) is skipped, so repeated calls cost nothing. The skip is an atomic claim_run per
// version (concurrent sweeps cannot both call the model); patch_teaser_tries is the read filter.
// Source text: the outline rsi-roadmap parses and caches ("?notes=<slug>").
// Result: public.patch_teasers, read by the Verse hero; without a row the hero
// shows "Neues in <version>". Graceful: every failure leaves the table untouched.
// A run that achieved nothing answers 5xx (no key 503, sweep or every model call failed 502): the
// cron monitor reads the status. Nothing retries the run, and a repeat meets the claims above; only the
// sweep's first table reads repeat themselves, on a clock-skewed token (_shared/clock-skew-retry.ts).
// Key = ANTHROPIC_API_KEY secret; model override via PATCH_TEASER_MODEL.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2.121.0';
import { VERSION_RE, buildPrompt, parseTeaser, type OutlineNode } from './_teaser.ts';
import { RETRY_COOLDOWN_MS, liveVersionOfSlug, pickSweepTargets, teaserPart, wantedVersions } from './_sweep.ts';
import { callClaude, THINKING_ROOM } from '../_shared/ai-ledger.ts';
import { withPosthog } from '../_shared/posthog.ts';
import { claimRun } from '../_shared/claim-run.ts';
import { retryClockSkew } from '../_shared/clock-skew-retry.ts';
import { failedCompletely } from '../_shared/job-result.ts';
import { safeEqual } from '../_shared/safe-equal.ts';

const MODEL = Deno.env.get('PATCH_TEASER_MODEL') ?? 'claude-sonnet-5-6';
const SPECTRUM_LIST_URL = 'https://robertsspaceindustries.com/api/spectrum/forum/channel/threads';
const SWEEP_CLAIM_MS = 5 * 60_000;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// deno-lint-ignore no-explicit-any
type Admin = any;

async function askClaude(prompt: string, key: string): Promise<string> {
  const body = await callClaude('patch-teaser', key, { model: MODEL, max_tokens: 200 + THINKING_ROOM, output_config: { effort: 'low' }, messages: [{ role: 'user', content: prompt }] }, 30_000);
  return body.content?.find((c) => c.type === 'text')?.text ?? '';
}

/** The patch-note outline of a thread, via rsi-roadmap (it parses and caches it). */
async function loadNodes(slug: string, serviceKey: string): Promise<OutlineNode[]> {
  const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/rsi-roadmap?notes=${encodeURIComponent(slug)}`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) return [];
  const body = (await res.json()) as { outlines?: Array<{ slug?: string; nodes?: OutlineNode[] }> };
  return body.outlines?.find((o) => o.slug === slug)?.nodes ?? [];
}

/** One version end to end. Never throws. */
async function generate(admin: Admin, version: string, slug: string, key: string, serviceKey: string): Promise<string> {
  try {
    const nodes = await loadNodes(slug, serviceKey);
    if (nodes.length === 0) return 'no_note';
    const teaser = parseTeaser(await askClaude(buildPrompt(version, nodes), key));
    if (!teaser) return 'model_failed';
    const { error } = await admin.from('patch_teasers')
      .upsert({ version, title_de: teaser.de, title_en: teaser.en, model: MODEL, generated_at: new Date().toISOString() });
    if (error) throw error;
    return 'generated';
  } catch (e) {
    console.error(`patch-teaser ${version}: ${(e as Error).message}`);
    return 'model_failed';
  }
}

async function sweep(admin: Admin, serviceKey: string): Promise<Response> {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  try {
    const since = new Date(Date.now() - RETRY_COOLDOWN_MS).toISOString();
    const [pv, builds, have, tries, live] = await Promise.all([
      retryClockSkew(() => admin.from('patch_versions').select('version')),
      retryClockSkew(() => admin.from('patch_channel_builds').select('version').eq('running', true)),
      retryClockSkew(() => admin.from('patch_teasers').select('version')),
      retryClockSkew(() => admin.from('patch_teaser_tries').select('version').gt('tried_at', since)),
      // patch_versions is never written, so the LIVE version comes from the current LIVE line's release-notes slug.
      retryClockSkew(() => admin.from('patch_stability_patches').select('notes_slug').order('live_at', { ascending: false }).limit(1)),
    ]);
    for (const r of [pv, builds, have, tries, live]) if (r.error) throw r.error;
    const liveSlug = String(live.data?.[0]?.notes_slug ?? '');
    const liveVersion = liveVersionOfSlug(liveSlug);
    const col = (r: { data: Array<{ version: unknown }> | null }) => (r.data ?? []).map((x) => x.version);
    const wanted = wantedVersions([...col(pv), liveVersion], col(builds));
    const haveSet = new Set(col(have).map(String));
    // Nothing missing: no Spectrum call, no model call.
    if (wanted.every((v) => haveSet.has(v))) return json({ ok: true, results: [] });
    if (!key) return json({ ok: false, error: 'no_key', status: 'no_key', results: [] }, 503);

    // One Spectrum lookup per 5 min however many callers arrive (the sweep is open to the publishable key).
    if (!(await claimRun(admin, 'patch-teaser:sweep', SWEEP_CLAIM_MS))) return json({ ok: true, results: [], status: 'throttled' });
    const list = await fetch(SPECTRUM_LIST_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-tavern-id': '1', 'user-agent': 'VerseCompanion/0.6 (+patch-teaser)' },
      body: JSON.stringify({ channel_id: '190048', page: 1, sort: 'newest' }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!list.ok) throw new Error(`spectrum ${list.status}`);
    const raw = ((await list.json()) as { data?: { threads?: Array<Record<string, unknown>> } }).data?.threads ?? [];
    const threads = raw.map((t) => ({ slug: String(t['slug'] ?? ''), subject: String(t['subject'] ?? '') }));

    const targets = pickSweepTargets({ wanted, threads, have: haveSet, recentlyTried: new Set(col(tries).map(String)), knownSlugs: liveVersion ? { [liveVersion]: liveSlug } : {} });
    const results: Array<{ version: string; status: string }> = [];
    for (const t of targets) {
      // Atomic claim BEFORE the call (claim_run): of N concurrent sweeps exactly one gets the version, and a crash or
      // timeout still cools it down for RETRY_COOLDOWN_MS. The tries row below stays for the read-side filter.
      if (!(await claimRun(admin, `patch-teaser:${t.version}`, RETRY_COOLDOWN_MS))) continue;
      await admin.from('patch_teaser_tries').upsert({ version: t.version, tried_at: new Date().toISOString() });
      results.push({ version: t.version, status: await generate(admin, t.version, t.slug, key, serviceKey) });
    }
    if (failedCompletely(results.map((r) => teaserPart(r.status)))) return json({ ok: false, error: 'model_failed', results }, 502);
    return json({ ok: true, results });
  } catch (e) {
    console.error(`patch-teaser sweep: ${(e as Error).message}`);
    return json({ ok: false, error: 'sweep_failed', results: [], status: 'sweep_failed' }, 502);
  }
}

Deno.serve(withPosthog('patch-teaser', async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  let body: { sweep?: boolean; version?: string; slug?: string; force?: boolean };
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }
  const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey, { auth: { persistSession: false } });

  // Sweep: open to any caller, missing rows only (see header). Nothing in the body steers it.
  if (body.sweep === true) return await sweep(admin, serviceKey);

  if (!serviceKey || !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${serviceKey}`)) return json({ error: 'forbidden' }, 403);
  const version = String(body.version ?? '');
  const slug = String(body.slug ?? '').toLowerCase();
  if (!VERSION_RE.test(version) || !/^[a-z0-9-]{1,160}$/.test(slug)) return json({ error: 'invalid_body' }, 400);
  try {
    if (body.force !== true) {
      const { data: have } = await admin.from('patch_teasers').select('version').eq('version', version).maybeSingle();
      if (have) return json({ ok: true, status: 'exists' });
    }
    const key = Deno.env.get('ANTHROPIC_API_KEY');
    if (!key) return json({ ok: false, error: 'no_key', status: 'no_key' }, 503);
    const status = await generate(admin, version, slug, key, serviceKey);
    return status === 'model_failed' ? json({ ok: false, error: status, status }, 502) : json({ ok: true, status });
  } catch (e) {
    console.error(`patch-teaser ${version}: ${(e as Error).message}`);
    return json({ ok: false, error: 'model_failed', status: 'model_failed' }, 502);
  }
}, { cron: true }));
