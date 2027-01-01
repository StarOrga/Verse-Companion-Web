// Board writer of the PostHog guard (service role). Applies the H5 rules: max 3 new machine items per UTC day,
// the same external_ref = one item (repeat → system thread message), overflow → one summary item per day.
// Imported by posthog-signal and service-health (Deno only; the decisions live in posthog-guard.ts and are tested).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2.121.0';
import { MAX_MACHINE_ITEMS_PER_DAY, buildSummaryBody, decideBoardAction, hogIso, isSummaryRef, notNewerVersion, summaryRef, utcDay, type Origin } from './posthog-guard.ts';

// Untyped service-role client: the generated Database types do not exist for these tables, so an explicit
// any-schema client keeps rows typed as any instead of never (and keeps createClient() results assignable).
// deno-lint-ignore no-explicit-any
export type Db = SupabaseClient<any, 'public', any>;

export interface MachineFinding {
  origin: Exclude<Origin, 'human'>;
  ref: string;
  /** Complete German Markdown body (buildItemBody). */
  body: string;
  /** One line for the summary / thread message when the item is not created. */
  line: string;
  /** Quota items: one per product per period, even after the first one was shipped. */
  oncePerPeriod?: boolean;
  /** When the finding last occurred. Given: no new item if a shipped one for the ref is newer (fixedByShipping). */
  lastSeen?: string;
  /** Reported from a window longer than the cron's rhythm: an occurrence the open item already tells of adds no message,
   *  and a ref an admin declined stays declined. Needs `lastSeen`. */
  once?: boolean;
  /** Version of the installed app the finding comes from, stored on the item: a shipped fix is only in a later one. */
  appVersion?: string;
}

export type FileResult = { action: 'created' | 'appended' | 'skipped' | 'suppressed' | 'overflow'; id?: string };

async function addSystemMessage(db: Db, feedbackId: string, body: string) {
  const { error } = await db.from('admin_feedback_messages').insert({ feedback_id: feedbackId, author_id: null, is_system: true, body });
  if (error) console.warn(`[guard-board] system message failed: ${error.message}`);
}

/** The item itself, or its newest system message, is younger than the occurrence. */
async function alreadyTold(db: Db, id: string, lastSeen: string): Promise<boolean> {
  const item = await db.from('admin_feedback').select('created_at').eq('id', id).limit(1);
  const msg = await db.from('admin_feedback_messages').select('created_at').eq('feedback_id', id).eq('is_system', true)
    .like('body', 'Erneut aufgetreten%').order('created_at', { ascending: false }).limit(1);
  const seen = Date.parse(hogIso(lastSeen) ?? '');
  return [item.data?.[0]?.created_at, msg.data?.[0]?.created_at].some((t) => !!t && seen <= Date.parse(String(t)));
}

export async function fileFinding(db: Db, f: MachineFinding, now = new Date()): Promise<FileResult> {
  const day = utcDay(now);
  const open = await db.from('admin_feedback').select('id').eq('external_ref', f.ref).in('status', ['open', 'in_progress', 'needs_input']).limit(1);
  const existingOpen = open.data?.[0]?.id as string | undefined;
  let anyExists = false;
  if (f.oncePerPeriod && !existingOpen) {
    const any = await db.from('admin_feedback').select('id').eq('external_ref', f.ref).limit(1);
    anyExists = !!any.data?.length;
  }
  let told = false;
  let declined = false;
  if (f.once && f.lastSeen) {
    if (existingOpen) told = await alreadyTold(db, existingOpen, f.lastSeen);
    else declined = !!(await db.from('admin_feedback').select('id').eq('external_ref', f.ref).eq('status', 'rejected').limit(1)).data?.length;
  }
  let lastShippedAt: string | null = null;
  let beforeFix = false;
  if (f.lastSeen && !existingOpen) {
    const shipped = await db.from('admin_feedback').select('shipped_at, app_version').eq('external_ref', f.ref).eq('status', 'shipped')
      .not('shipped_at', 'is', null).order('shipped_at', { ascending: false }).limit(1);
    if (shipped.error) console.warn(`[guard-board] shipped lookup failed: ${shipped.error.message}`);
    lastShippedAt = (shipped.data?.[0]?.shipped_at as string | undefined) ?? null;
    beforeFix = notNewerVersion(f.appVersion, shipped.data?.[0]?.app_version as string | undefined);
  }
  const since = `${day}T00:00:00.000Z`;
  const cnt = await db.from('admin_feedback').select('id, external_ref', { count: 'exact' }).neq('origin', 'human').gte('created_at', since);
  const newToday = ((cnt.data ?? []) as { external_ref: string | null }[]).filter((r) => !isSummaryRef(r.external_ref)).length;

  const action = decideBoardAction({ existingOpen: !!existingOpen, existingAnyStatus: anyExists, oncePerPeriod: !!f.oncePerPeriod, newToday, cap: MAX_MACHINE_ITEMS_PER_DAY, lastSeen: f.lastSeen, lastShippedAt, told, declined, beforeFix });

  if (action === 'append' && existingOpen) {
    await addSystemMessage(db, existingOpen, `Erneut aufgetreten (${now.toISOString().slice(0, 16).replace('T', ' ')} UTC): ${f.line}`);
    return { action: 'appended', id: existingOpen };
  }
  if (action === 'skip') return { action: 'skipped' };
  if (action === 'suppress') return { action: 'suppressed' };
  if (action === 'create') {
    const ins = await db.from('admin_feedback').insert({ author_id: null, body: f.body, status: 'open', origin: f.origin, external_ref: f.ref, ...(f.appVersion ? { app_version: f.appVersion.slice(0, 80) } : {}) }).select('id').single();
    if (ins.error) {
      // 23505 = a parallel run created the same open ref first → treat as a repeat.
      if (ins.error.code === '23505') {
        const again = await db.from('admin_feedback').select('id').eq('external_ref', f.ref).in('status', ['open', 'in_progress', 'needs_input']).limit(1);
        const id = again.data?.[0]?.id as string | undefined;
        if (id) { await addSystemMessage(db, id, `Erneut aufgetreten: ${f.line}`); return { action: 'appended', id }; }
      }
      console.warn(`[guard-board] insert failed: ${ins.error.message}`);
      return { action: 'skipped' };
    }
    return { action: 'created', id: ins.data.id as string };
  }
  // overflow → one summary item per day
  const ref = summaryRef(day);
  const sum = await db.from('admin_feedback').select('id, body').eq('external_ref', ref).in('status', ['open', 'in_progress', 'needs_input']).limit(1);
  const row = sum.data?.[0] as { id: string; body: string } | undefined;
  if (row) {
    await addSystemMessage(db, row.id, `Weiterer Fund: ${f.line}`);
    return { action: 'overflow', id: row.id };
  }
  const ins = await db.from('admin_feedback').insert({ author_id: null, body: buildSummaryBody(day, [f.line]), status: 'open', origin: f.origin, external_ref: ref }).select('id').single();
  if (ins.error) console.warn(`[guard-board] summary insert failed: ${ins.error.message}`);
  return { action: 'overflow', id: ins.data?.id };
}

/** Throttle for the verify_jwt=false cron endpoints: true when the mode ran less than minMs ago. Stamps on pass. */
export async function throttled(db: Db, mode: string, minMs: number, now = new Date()): Promise<boolean> {
  const r = await db.from('guard_runs').select('last_run_at').eq('mode', mode).maybeSingle();
  const last = r.data?.last_run_at ? Date.parse(r.data.last_run_at) : 0;
  if (now.getTime() - last < minMs) return true;
  await db.from('guard_runs').upsert({ mode, last_run_at: now.toISOString() });
  return false;
}
