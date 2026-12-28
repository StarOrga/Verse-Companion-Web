// supabase/functions/patch-stability-sample/index.ts
// patch-stability-sample — the daily sampler behind the patch board's
// stability indicator (spec: docs/superpowers/specs/2026-09-05-patch-stability-indicator-design.md).
//
// One run, once a day (pg_cron → pg_net → here):
//   1. Spectrum forum 190048 thread list → which LIVE lines exist, their
//      release-notes and Hotfix-Central threads → upsert patch_stability_patches.
//   2. For the newest line AND the one before it (its threads still receive
//      comments): both threads' nested payload → reply/vote counts, the 25
//      top-voted replies' Issue-Council ticket metrics, hotfix events.
//   3. status.robertsspaceindustries.com/issues/index.json → unplanned minutes
//      over the trailing 7 days, open incident. Page unreadable -> the newest
//      stored sample's two values are carried over, never "0 minutes".
//   4. CIG Known Issues article (Zendesk Help Center API) → entry count per
//      section, when its title names the line.
//   → one row per line in patch_stability_samples (upsert on the day).
//   5. The same thread list also yields the Hotfix / PTU / Evocati builds
//      (channels.ts): start date, wave, reply counts and the top-reply ticket
//      shares of the newest + previous build per channel → patch_channel_builds,
//      which verse_digest() serves as patch.channel_info.
//
// `?backfill=1` registers every LIVE line the forum still lists (6 pages ≈ two
// years) with its measured END-STATE, for lines that predate the sampler.
//
// verify_jwt=false (config.toml): public data, no user data. The plain daily
// path is self-throttled (skips when the newest sample is < 6 h old) and
// writes only public data. `?backfill=1` / `?force=1` bypass the throttle, so
// they require the service-role bearer token — see the auth check in
// Deno.serve below.
//
// The formula is NOT here. Raw numbers only — see src/app/news/patch-stability.ts.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2.121.0';
import {
  LivePatch,
  ReplyRow,
  StatusColumns,
  StatusIssue,
  ThreadRow,
  detectLiveThreads,
  draftBlocksOf,
  finalOutage,
  kbSnapshot,
  parseCigFixSentence,
  parseHotfixEvents,
  statusColumns,
  statusIssuesOf,
  topReplyMetrics,
} from './parsers.ts';
import { ChannelBuild, groupChannelBuilds, newestHotfixDate, patchVersionPlan } from './channels.ts';
import { withPosthog } from '../_shared/posthog.ts';
import { safeEqual } from '../_shared/safe-equal.ts';

// No generated Database types here: an any-schema client keeps rows usable instead of `never`.
// deno-lint-ignore no-explicit-any
type Db = SupabaseClient<any, 'public', any>;

const RSI_BASE = 'https://robertsspaceindustries.com';
const SPECTRUM_LIST_URL = `${RSI_BASE}/api/spectrum/forum/channel/threads`;
const SPECTRUM_THREAD_URL = `${RSI_BASE}/api/spectrum/forum/thread/nested`;
const PATCH_NOTES_CHANNEL_ID = 190048;
const STATUS_URL = 'https://status.robertsspaceindustries.com/issues/index.json';
const KB_URL = 'https://support.robertsspaceindustries.com/api/v2/help_center/en-us/articles/360056254754.json';
const USER_AGENT = 'VerseCompanion/0.6 (+patch-stability)';

const LIST_PAGES_DAILY = 3;
const LIST_PAGES_BACKFILL = 6;
const THROTTLE_MS = 6 * 60 * 60 * 1000;
const WINDOW_DAYS = 7;
const TIMEOUT_MS = 15_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

let adminClient: Db | null = null;
function admin() {
  return adminClient ??= createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
}

async function fetchJson(url: string, init: RequestInit): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const spectrumHeaders = {
  'Content-Type': 'application/json',
  'Accept': 'application/json',
  'X-Tavern-Id': '1',
  'User-Agent': USER_AGENT,
};

async function listThreads(pages: number): Promise<ThreadRow[]> {
  const rows: ThreadRow[] = [];
  const seen = new Set<number>();
  for (let page = 1; page <= pages; page++) {
    let payload: { data?: { threads?: unknown[] } };
    try {
      payload = await fetchJson(SPECTRUM_LIST_URL, {
        method: 'POST',
        headers: spectrumHeaders,
        body: JSON.stringify({ channel_id: PATCH_NOTES_CHANNEL_ID, page, sort: 'newest' }),
      }) as { data?: { threads?: unknown[] } };
    } catch (err) {
      if (page === 1) throw err;
      console.error(`patch-stability: thread list page ${page} failed:`, err);
      break;
    }
    const threads = payload?.data?.threads ?? [];
    if (threads.length === 0) break;
    for (const t of threads) {
      const r = t as Record<string, unknown>;
      const id = Number(r['id']);
      if (!Number.isFinite(id) || seen.has(id)) continue; // pinned threads repeat on every page
      seen.add(id);
      rows.push({
        id,
        slug: String(r['slug'] ?? ''),
        subject: String(r['subject'] ?? ''),
        time_created: Number(r['time_created']) || 0,
        replies_count: Number(r['replies_count']) || 0,
        votes: r['votes'] as { count?: number } | undefined,
      });
    }
  }
  return rows;
}

interface ThreadPayload {
  replies_count: number;
  votes: number;
  replies: ReplyRow[];
  content_blocks: unknown;
}

async function fetchThread(slug: string): Promise<ThreadPayload | null> {
  try {
    const payload = await fetchJson(SPECTRUM_THREAD_URL, {
      method: 'POST',
      headers: spectrumHeaders,
      body: JSON.stringify({ slug, channel_id: String(PATCH_NOTES_CHANNEL_ID), sort: 'votes', page: 1 }),
    }) as { data?: Record<string, unknown> };
    const d = payload?.data;
    if (!d) return null;
    return {
      replies_count: Number(d['replies_count']) || 0,
      votes: Number((d['votes'] as { count?: number } | undefined)?.count) || 0,
      replies: Array.isArray(d['replies']) ? (d['replies'] as ReplyRow[]) : [],
      content_blocks: d['content_blocks'],
    };
  } catch (err) {
    console.error(`patch-stability: thread ${slug} failed:`, err);
    return null;
  }
}

async function fetchStatusIssues(): Promise<StatusIssue[] | null> {
  try {
    const issues = statusIssuesOf(await fetchJson(STATUS_URL, { headers: { 'User-Agent': USER_AGENT } }));
    if (!issues) console.error('patch-stability: status answer has no pages, its shape changed');
    return issues;
  } catch (err) {
    console.error('patch-stability: status fetch failed:', err);
    return null;
  }
}

async function fetchKbArticle(): Promise<{ title?: string; edited_at?: string; body?: string } | null> {
  try {
    const payload = await fetchJson(KB_URL, { headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' } }) as { article?: Record<string, unknown> };
    const a = payload?.article;
    return a
      ? {
          title: String(a['title'] ?? ''),
          edited_at: typeof a['edited_at'] === 'string' && a['edited_at'] ? a['edited_at'] : undefined,
          body: String(a['body'] ?? ''),
        }
      : null;
  } catch (err) {
    console.error('patch-stability: KB fetch failed:', err);
    return null;
  }
}

/** Merge the top-25 replies of both threads into one 50-reply population. */
function communityOf(rn: ThreadPayload | null, hf: ThreadPayload | null) {
  const replies = [...(rn?.replies ?? []), ...(hf?.replies ?? [])];
  return topReplyMetrics(replies);
}

async function upsertPatch(patch: LivePatch, rn: ThreadPayload | null, extra: Record<string, unknown> = {}) {
  const text = rn ? draftBlocksOf(rn.content_blocks).map((b) => b.text).join('\n') : '';
  const cig = text ? parseCigFixSentence(text) : null;
  // Only send the cig_* keys when the sentence actually parsed: PostgREST
  // writes only the keys present in the body, so omitting them here keeps
  // yesterday's values instead of nulling them out on an unparsable edit.
  const cigFields = cig
    ? {
        cig_fixes: cig.fixes,
        cig_fixes_ic: cig.fromIssueCouncil,
        cig_crash_fixes: cig.crashFixes,
        cig_exploit_fixes: cig.exploitFixes,
      }
    : {};
  const { error } = await admin().from('patch_stability_patches').upsert({
    patch_line: patch.line,
    live_at: patch.liveAt,
    notes_thread_id: patch.notes.id,
    notes_slug: patch.notes.slug,
    hotfix_thread_id: patch.hotfix?.id ?? null,
    hotfix_slug: patch.hotfix?.slug ?? null,
    ...cigFields,
    updated_at: new Date().toISOString(),
    ...extra,
  }, { onConflict: 'patch_line' });
  if (error) throw new Error(`patches upsert ${patch.line}: ${error.message}`);
}

/** The status columns of the newest stored sample, for a run that could not read the status page. */
async function previousStatus(): Promise<StatusColumns | null> {
  const { data, error } = await admin()
    .from('patch_stability_samples')
    .select('outage_min_7d, open_incident')
    .order('sampled_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`previous status: ${error.message}`);
  return data ? { outage_min_7d: Number(data.outage_min_7d), open_incident: data.open_incident === true } : null;
}

async function sampleLine(patch: LivePatch, issues: StatusIssue[] | null, kb: Awaited<ReturnType<typeof fetchKbArticle>>, now: Date) {
  const [rn, hf] = await Promise.all([
    fetchThread(patch.notes.slug),
    patch.hotfix ? fetchThread(patch.hotfix.slug) : Promise.resolve(null),
  ]);
  if (!rn) throw new Error(`release-notes thread unavailable for ${patch.line}`);
  await upsertPatch(patch, rn);

  const community = communityOf(rn, hf);
  const status = statusColumns(
    issues,
    new Date(now.getTime() - WINDOW_DAYS * DAY_MS).toISOString(),
    now.toISOString(),
    issues ? null : await previousStatus(),
  );
  if (!status) throw new Error(`status page unread and no earlier sample for ${patch.line}`);
  const snap = kb ? kbSnapshot(kb, patch.line) : null;

  const { error } = await admin().from('patch_stability_samples').upsert({
    patch_line: patch.line,
    sampled_on: now.toISOString().slice(0, 10),
    sampled_at: now.toISOString(),
    rn_replies: rn.replies_count,
    rn_votes: rn.votes,
    hf_replies: hf?.replies_count ?? null,
    hf_votes: hf?.votes ?? null,
    top_ticket_share: community.ticketShare,
    top_ticket_vote_share: community.ticketVoteShare,
    top_tickets: community.tickets,
    hotfix_events: hf ? parseHotfixEvents(hf.content_blocks) : [],
    ...status,
    kb_open_total: snap?.openTotal ?? null,
    kb_by_section: snap?.bySection ?? null,
    kb_anchor_ids: snap?.anchorIds ?? null,
    kb_edited_at: snap?.editedAt || null,
  }, { onConflict: 'patch_line,sampled_on' });
  if (error) throw new Error(`samples upsert ${patch.line}: ${error.message}`);
  return { rn, hf, community };
}

/**
 * Hotfix / PTU / Evocati builds (channels.ts) -> patch_channel_builds. Reply
 * counts come free from the list; the top-reply ticket shares need one nested
 * fetch, so only the running build and the newest other build per channel
 * are measured (<= 6 fetches). Everything else keeps its stored numbers.
 */
async function sampleChannels(rows: ThreadRow[], now: Date) {
  const central = rows.filter((r) => /Hotfix Central/i.test(r.subject) && /LIVE/.test(r.subject));
  const hotfixStart = new Map<number, string>();
  const payloads = new Map<number, ThreadPayload | null>();
  for (const r of central.slice(0, 2)) {
    const p = await fetchThread(r.slug);
    payloads.set(r.id, p);
    const d = p ? newestHotfixDate(parseHotfixEvents(p.content_blocks)) : null;
    if (d) hotfixStart.set(r.id, d);
  }
  const builds = groupChannelBuilds(rows, now, hotfixStart);
  const measured: ChannelBuild[] = [];
  for (const channel of ['hotfix', 'ptu', 'evocati'] as const) {
    const mine = builds.filter((b) => b.channel === channel).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    measured.push(...mine.slice(0, 2));
  }
  const out: Record<string, unknown>[] = [];
  for (const b of measured) {
    const payload = payloads.has(b.newest.id) ? payloads.get(b.newest.id)! : await fetchThread(b.newest.slug);
    const m = payload ? topReplyMetrics(payload.replies) : null;
    out.push({
      channel: b.channel,
      version: b.version,
      line: b.line,
      started_at: b.startedAt,
      thread_first_at: b.threadFirstAt,
      wave: b.wave,
      thread_count: b.threadCount,
      replies: b.replies,
      votes: b.votes,
      running: b.running,
      // Only send the ticket shares when the nested fetch worked: an omitted
      // key keeps yesterday's value instead of nulling it.
      ...(m ? { top_ticket_share: m.ticketShare, top_ticket_vote_share: m.ticketVoteShare } : {}),
      updated_at: now.toISOString(),
    });
  }
  if (out.length === 0) return 0;
  const { error } = await admin().from('patch_channel_builds').upsert(out, { onConflict: 'channel,version' });
  if (error) throw new Error(`channel builds upsert: ${error.message}`);
  return out.length;
}

/**
 * Keeps public.patch_versions current (the API's /v1/patch and the digest's channels read it).
 * A channel's row is only written when its version changed, so detected_at stays the moment the
 * version was first seen.
 */
async function writePatchVersions(rows: ThreadRow[], now: Date): Promise<number> {
  const plan = patchVersionPlan(rows, groupChannelBuilds(rows, now, new Map()));
  if (plan.upsert.length === 0) return 0;
  const db = admin();
  const { data, error } = await db.from('patch_versions').select('channel, version');
  if (error) throw new Error(`patch_versions read: ${error.message}`);
  const have = new Map((data ?? []).map((r: { channel: string; version: string }) => [r.channel, r.version]));
  const changed = plan.upsert
    .filter((r) => have.get(r.channel) !== r.version)
    .map((r) => ({ ...r, detected_at: now.toISOString() }));
  if (changed.length) {
    const up = await db.from('patch_versions').upsert(changed, { onConflict: 'channel' });
    if (up.error) throw new Error(`patch_versions upsert: ${up.error.message}`);
  }
  const stale = plan.clear.filter((c) => have.has(c));
  if (stale.length) {
    const del = await db.from('patch_versions').delete().in('channel', stale);
    if (del.error) throw new Error(`patch_versions clear: ${del.error.message}`);
  }
  return changed.length + stale.length;
}

async function newestSampleAt(): Promise<{ at: number; readable: boolean }> {
  const { data, error } = await admin()
    .from('patch_stability_samples')
    .select('sampled_at')
    .order('sampled_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    // Fail closed: an unreadable throttle state must skip the run, not
    // silently bypass it.
    console.error('patch-stability: throttle lookup failed:', error.message);
    return { at: Date.now(), readable: false };
  }
  const t = data ? Date.parse(String((data as { sampled_at: string }).sampled_at)) : NaN;
  return { at: Number.isFinite(t) ? t : 0, readable: true };
}

async function runDaily(force: boolean): Promise<Response> {
  const now = new Date();
  if (!force) {
    const newest = await newestSampleAt();
    if (now.getTime() - newest.at < THROTTLE_MS) {
      if (!newest.readable) return json({ ok: false, error: 'throttle_unreadable' }, 503);
      return json({ ok: true, skipped: true });
    }
  }
  const rows = await listThreads(LIST_PAGES_DAILY);
  const lines = detectLiveThreads(rows).slice(0, 2); // newest + previous
  const [issues, kb] = await Promise.all([fetchStatusIssues(), fetchKbArticle()]);
  const done: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const patch = lines[i];
    try {
      const result = await sampleLine(patch, issues, kb, now);
      done.push(patch.line);
      if (i === 1) {
        // The previous line stopped being current the moment the newer one
        // went live -- that is its end-state window, not "now". Without
        // this the daily path would never write final_* for a line that
        // goes live after the one-shot backfill (F2).
        const days = Math.max(1, (Date.parse(lines[0].liveAt) - Date.parse(lines[1].liveAt)) / DAY_MS);
        await upsertPatch(patch, result.rn, {
          final_replies: result.rn.replies_count,
          ...finalOutage(issues, lines[1].liveAt, lines[0].liveAt, days),
          final_ticket_share: result.community.ticketShare,
          final_ticket_vote_share: result.community.ticketVoteShare,
        });
      }
    } catch (err) {
      console.error(`patch-stability: line ${patch.line} failed:`, err);
    }
  }
  let channels = 0;
  try {
    channels = await sampleChannels(rows, now);
  } catch (err) {
    console.error('patch-stability: channel builds failed:', err);
  }
  let versions = 0;
  try {
    versions = await writePatchVersions(rows, now);
  } catch (err) {
    console.error(`patch-stability-sample versions: ${(err as Error).message}`);
  }
  const result = { lines: done, channelBuilds: channels, patchVersions: versions };
  // The samples are the job: with none stored the day is lost, whatever the by-products did. A repeat is safe,
  // the throttle looks at the newest sample and every write is an upsert.
  if (done.length === 0) return json({ ok: false, error: lines.length ? 'no_line_sampled' : 'no_live_threads', ...result }, 502);
  return json({ ok: true, ...result });
}

/**
 * End-state for every LIVE line on the board: replies and top-reply ticket
 * metrics of both threads, unplanned status minutes per live day over the
 * line's whole window (live_at → next line's live_at, or now).
 */
async function runBackfill(): Promise<Response> {
  const now = new Date();
  const rows = await listThreads(LIST_PAGES_BACKFILL);
  const lines = detectLiveThreads(rows); // newest first
  const issues = await fetchStatusIssues();
  let registered = 0;
  for (let i = 0; i < lines.length; i++) {
    const patch = lines[i];
    const endIso = i === 0 ? now.toISOString() : lines[i - 1].liveAt;
    const days = Math.max(1, (Date.parse(endIso) - Date.parse(patch.liveAt)) / DAY_MS);
    try {
      const [rn, hf] = await Promise.all([
        fetchThread(patch.notes.slug),
        patch.hotfix ? fetchThread(patch.hotfix.slug) : Promise.resolve(null),
      ]);
      if (!rn) continue;
      // Ticket shares use every OPEN thread (RN only before 4.9, RN + HF from
      // 4.9 on) — the same mixed population the daily path measures.
      // final_replies stays RN-only because it is the one count comparable
      // across every line (Hotfix Central threads were locked before 4.9).
      const community = communityOf(rn, hf);
      // Register the line, its threads and the CIG counts regardless -- but
      // the CURRENT line (i === 0) is still live, so it gets no final_* yet.
      // Stamping an end-state here would make the panel print "this patch
      // ran before daily sampling started" on the patch that is live right
      // now (F3); the daily path (runDaily) fills its final_* once a newer
      // line goes live.
      if (i === 0) {
        await upsertPatch(patch, rn);
      } else {
        await upsertPatch(patch, rn, {
          final_replies: rn.replies_count,
          ...finalOutage(issues, patch.liveAt, endIso, days),
          final_ticket_share: community.ticketShare,
          final_ticket_vote_share: community.ticketVoteShare,
        });
      }
      registered++;
    } catch (err) {
      console.error(`patch-stability backfill ${patch.line} failed:`, err);
    }
  }
  if (registered === 0) return json({ ok: false, error: 'no_line_registered', registered }, 502);
  return json({ ok: true, registered });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

Deno.serve(withPosthog('patch-stability-sample', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (!SUPABASE_URL || !SERVICE_KEY) return json({ ok: false, error: 'service role not configured' }, 500);
  const url = new URL(req.url);
  const wantsBackfill = url.searchParams.get('backfill') === '1';
  const wantsForce = url.searchParams.get('force') === '1';
  if (wantsBackfill || wantsForce) {
    const authHeader = req.headers.get('authorization');
    if (!safeEqual(authHeader ?? '', `Bearer ${SERVICE_KEY}`)) {
      return json({ ok: false, error: 'operator paths require the service role' }, 401);
    }
  }
  try {
    if (wantsBackfill) return await runBackfill();
    return await runDaily(wantsForce);
  } catch (err) {
    console.error('patch-stability-sample failed:', err);
    return json({ ok: false, error: 'sample_failed' }, 500); // public route: the reason stays in the log
  }
}, { cron: true }));
