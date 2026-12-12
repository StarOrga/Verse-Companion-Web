/**
 * Gate for the admin-feedback routine — everything an idle cycle needs, in one
 * token-free call, so Claude reads ONE line instead of a 123-KB runbook.
 *
 * Why this exists (concept 2026-09-13-feedback-routine-takt-anweisung, E4a):
 * 29 of the last 50 routine runs were empty, and each of them still read the
 * whole runbook, ran five SQL reads, swept 18 worktrees and rendered a card —
 * ≈2.3 min and a full context of tokens per cycle, 24× a day, competing with
 * the admin's own sessions for the same usage limit (18 % of runs died on it).
 * This script does the deterministic part of a cycle without a model:
 *
 *   check      (default)  0. proof of life: `last_seen_at` + `next_run_at` go in with
 *                            the first query, before anything that can be slow
 *                         1. run lock: is another run still working?
 *                         2. reaper: reopen stale claims — but only those whose
 *                            worktree shows no activity (the liveness check the
 *                            red team demanded; a bare timer reopened live claims
 *                            before — memory feedback-reaper-reopens-live-claims)
 *                         3. one SQL with the queue counts (a)–(f), `and triaged`
 *                            included (the security gate the prompt had lost)
 *                         4. closing heartbeat stamp incl. `note` and `state`
 *                         → prints a summary line on stderr and ONE JSON line on
 *                           stdout. verdict ∈ idle | running | work | error
 *   start-run             take the run lock (state=running); prints acquired:true|false
 *   end-run               release it (state=idle|paused, note)
 *   heartbeat             stamp only (mid-run proof of life)
 *
 * The caller is scripts/routine-watcher.mjs (every 3 min, no model), which starts
 * a headless run on `work`; the run itself uses `check --in-run` to drain.
 *
 * Fail-open by design: any SQL/token failure yields verdict=error, exit 2. A
 * broken gate must never look like an empty queue. The dot answers "is the
 * routine alive on the PC" (step 0); a gate that reached the board and then
 * failed says so with note=gate-error, which the panel's tooltip shows.
 *
 * Token: `--token <pat>` > env SUPABASE_ACCESS_TOKEN > Windows Credential
 * Manager entry "Supabase CLI:supabase" (what `supabase login` stores; read via
 * a throw-away PowerShell script, decoded as UTF-8 — see memory
 * supabase-headless-sql-via-cli-token). The token is never printed.
 *
 * Usage (from the repo root of the PRIMARY checkout, never a worktree):
 *   node scripts/routine-gate.mjs check [--in-run] [--now <iso>] [--dry-run]
 *   node scripts/routine-gate.mjs start-run --note claimed:3
 *   node scripts/routine-gate.mjs end-run --state idle --note shipped:2
 *   node scripts/routine-gate.mjs heartbeat --note running
 *   node scripts/routine-gate.mjs sql --file <path.sql>          (or --query "<sql>", or stdin)
 *     Runs ONE statement through the same Management-API path the gate uses and
 *     prints the rows as a JSON array — the fallback for a working run whose
 *     Supabase MCP is not authorised (observed 2026-09-13 13:27 tick). Same power
 *     as the MCP (service role), same token rule: never on the command line.
 *   concept-publish --file <html> --title "<t>" [--feedback <uuid>] [--id <uuid>]
 *     Hosts an interactive concept page ON the website (admin feedback #224):
 *     inserts a `concept_pages` row (or, with --id, replaces its html/title and
 *     bumps `reload_counter` so an open page reloads itself) and prints ONE JSON
 *     line { id, url } — the url is what goes into the feedback thread.
 *   concept-read --id <uuid> [--mark-processed]
 *     Prints { id, title, decisions, submitted_at, processed_at } — what the
 *     admin chose on the hosted page. --mark-processed stamps processed_at so
 *     the page's panel returns to "ready". See docs/feedback-routine/concepts.md.
 *   attachment --url "<public attachment URL | <uid>/<file>>" [--out <dir>]
 *     Downloads one feedback attachment (screenshot or file) from the PRIVATE
 *     `feedback-images` bucket (AUD-115) to <out | tmpdir/sc-feedback-attachments>
 *     and prints ONE JSON line { path, file, bytes, contentType } — then read
 *     the file with the Read tool. The service key is fetched through the
 *     Management API with the same token and stays in memory only: never
 *     logged, printed or written. See docs/feedback-routine/user-feedback.md.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PROJECT_REF = 'hcnqhvzlavdycidqyaai';
const HEARTBEAT_ID = 'admin-feedback-routine';
/** The watcher's Task Scheduler interval (scripts/lib/routine-watcher-core.mjs); the panel reads it as next_run_at. */
const WATCH_INTERVAL_MIN = 3;
/** A run lock older than this belongs to a dead run and may be taken over. */
const RUN_LOCK_MAX_MIN = 180;
/** Reaper: a claim without a PR older than this is a candidate for reopening … */
const STALE_CLAIM_MIN = 60;
/** … unless its worktree showed git activity inside this window. */
const WORKTREE_LIVE_MIN = 60;
/**
 * Lock liveness (0.85.12): a run whose Desktop session — transcript plus its
 * subagents' transcripts — has not written for this long is dead (the app was
 * quit, the session crashed, the usage limit killed it) and its lock is released
 * on the next tick instead of after RUN_LOCK_MAX_MIN. 2026-09-17: the app quit
 * at 19:41 under a run started 19:14 and every tick until 22:14 would have said
 * "running" over two stranded worktrees.
 */
const RUN_DEAD_MIN = 30;
/** …but a fresh lock gets this long before its transcript is judged at all. */
const RUN_LOCK_GRACE_MIN = 15;

const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'check';
const flag = (n, d = null) => { const i = argv.indexOf(`--${n}`); return i === -1 ? d : argv[i + 1]; };
const has = (n) => argv.includes(`--${n}`);
const log = (...m) => console.error('[routine-gate]', ...m);
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const nextRunAt = (fromMs = Date.now()) => new Date(fromMs + WATCH_INTERVAL_MIN * 60_000);

// ---------------------------------------------------------------- token
/** Cap on the PowerShell Credential Manager read, well below the watcher's 120 s kill. */
export const TOKEN_READ_TIMEOUT_MS = 30_000;
/** A step of `check` slower than this is named on stderr, so a kill shows where the time went. */
const SLOW_STEP_MS = 5_000;
/** Cap on each git call of the reaper's worktree liveness check. */
const GIT_TIMEOUT_MS = 15_000;
function readCredentialManagerToken() {
  if (process.platform !== 'win32') return null;
  const dir = mkdtempSync(join(tmpdir(), 'rg-'));
  const ps1 = join(dir, 'cred.ps1');
  writeFileSync(ps1, `
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class CredMan {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct CREDENTIAL { public uint Flags; public uint Type; public string TargetName; public string Comment; public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist; public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string target, uint type, uint flags, out IntPtr cred);
}
"@
$p=[IntPtr]::Zero
if(-not [CredMan]::CredRead("Supabase CLI:supabase",1,0,[ref]$p)){ exit 3 }
$c=[Runtime.InteropServices.Marshal]::PtrToStructure($p,[type][CredMan+CREDENTIAL])
$b=New-Object byte[] $c.CredentialBlobSize
[Runtime.InteropServices.Marshal]::Copy($c.CredentialBlob,$b,0,$c.CredentialBlobSize)
[Console]::Out.Write([Text.Encoding]::UTF8.GetString($b))
`);
  try {
    // Capped: `Add-Type` compiles C# on every call, and on a loaded PC (2026-12-12 18:3x, a game plus
    // several sessions) this read stalled until the watcher killed the gate — silently, stderr empty,
    // and the panel went red for 30 minutes while the PC was on.
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { encoding: 'utf8', windowsHide: true, timeout: TOKEN_READ_TIMEOUT_MS });
    if (r.error?.code === 'ETIMEDOUT') throw new Error(`token read from Credential Manager timed out after ${TOKEN_READ_TIMEOUT_MS / 1000}s`);
    const tok = (r.stdout || '').trim();
    return r.status === 0 && tok.startsWith('sbp_') && tok.length > 30 ? tok : null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function resolveToken() {
  const t = flag('token') || process.env.SUPABASE_ACCESS_TOKEN || readCredentialManagerToken();
  if (!t) throw new Error('no Supabase access token (use --token, SUPABASE_ACCESS_TOKEN, or `supabase login`)');
  return t;
}

// ---------------------------------------------------------------- sql
let TOKEN = null;
/**
 * The resolved token, read once per process. The watcher hands it to its gate children as
 * SUPABASE_ACCESS_TOKEN, so a tick pays for the PowerShell read once instead of once per gate call.
 */
export function accessToken() {
  if (!TOKEN) TOKEN = resolveToken();
  return TOKEN;
}
export async function sql(query) {
  accessToken();
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    // Without a cap a dead socket (the PC just woke) hangs until the watcher kills the gate: `exit null`, no cause.
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL HTTP ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// ---------------------------------------------------------------- pieces
async function readHeartbeat() {
  const rows = await sql(`select id, last_seen_at, note, next_run_at, run_started_at, run_finished_at, state
    from public.routine_heartbeat where id = ${q(HEARTBEAT_ID)}`);
  return rows[0] ?? null;
}
/**
 * Proof of life first: the stamp the panel judges (`last_seen_at`, `next_run_at`) goes in with the
 * very first query and returns the row the lock check needs, so a slow reaper, git call or count
 * after it can no longer leave the panel red while the PC is on. `note` and `state` stay as they
 * are; the closing stamp of `check` sets them. No row yet ⇒ null, and the closing stamp inserts it.
 */
async function touchHeartbeat(next) {
  const rows = await sql(`update public.routine_heartbeat
    set last_seen_at = now(), next_run_at = ${q(next.toISOString())}, updated_at = now()
    where id = ${q(HEARTBEAT_ID)}
    returning id, last_seen_at, note, next_run_at, run_started_at, run_finished_at, state`);
  return rows[0] ?? null;
}
/** Runs one step of `check` and names it on stderr when it was slow. */
async function step(name, fn) {
  const t0 = Date.now();
  try { return await fn(); } finally {
    const ms = Date.now() - t0;
    if (ms > SLOW_STEP_MS) log(`slow step ${name}: ${Math.round(ms / 1000)}s`);
  }
}
function lockHeldBy(hb, now) {
  if (!hb || hb.state !== 'running' || !hb.run_started_at) return false;
  const started = Date.parse(hb.run_started_at);
  const finished = hb.run_finished_at ? Date.parse(hb.run_finished_at) : null;
  if (finished !== null && finished >= started) return false;
  return now - started < RUN_LOCK_MAX_MIN * 60_000;
}
// ---- lock liveness: which session holds the lock, and is it still writing?
/** `.claude/routine-run.json` in the primary checkout — written by start-run, removed by end-run. Git-ignored. */
function runFile() {
  return join(repoRoots().root, '.claude', 'routine-run.json');
}
function recordRunSession(sid, startedAt) {
  try { writeFileSync(runFile(), JSON.stringify({ sid, startedAt }, null, 2)); } catch (e) { log(`could not record the run session: ${e.message}`); }
}
function readRunSession() {
  try { return JSON.parse(readFileSync(runFile(), 'utf8')); } catch { return null; }
}
function clearRunSession() {
  try { rmSync(runFile(), { force: true }); } catch { /* nothing to clear */ }
}
/** The checkout under .claude/worktrees a headless run is started in (routine-watcher.mjs). */
export const RUNNER_NAME = 'scc-runner';
/** Claude Code keeps one transcript dir per checkout path: ~/.claude/projects/<path with every non-alphanumeric as '-'>. */
export function transcriptDirFor(root, home = homedir()) {
  return join(home, '.claude', 'projects', root.replace(/[^A-Za-z0-9]/g, '-'));
}
/**
 * Newest write (ms) among a session's transcript and its subagents' transcripts;
 * with sid=null the newest write of ANY session in that transcript dir (the
 * fallback when the lock holder was not recorded). null when nothing exists.
 */
const ACTIVITY_RECORD_TYPES = new Set(['user', 'assistant', 'system', 'progress']);
const ACTIVITY_TAIL_BYTES = 64 * 1024;
/**
 * When did this transcript last carry a REAL record — a user/assistant/system/
 * progress line with a timestamp? The Desktop app also appends untimestamped
 * bookkeeping records (custom-title, last-prompt, mode, queue-operation) whenever
 * a session is merely touched (listed, focused, retitled); those moved the file's
 * mtime on 2026-09-17 21:43 for a run that had been dead since 21:26 and kept
 * its lock alive. Falls back to the mtime when the tail holds no such record
 * (an empty or foreign file), which is the safe direction: a live session
 * always has a fresh real record.
 */
export function transcriptActivity(file) {
  let fd;
  try { fd = openSync(file, 'r'); } catch { return null; }
  try {
    const size = fstatSync(fd).size;
    const len = Math.min(size, ACTIVITY_TAIL_BYTES);
    const buf = Buffer.alloc(len);
    if (len > 0) readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line.startsWith('{')) continue;
      let rec;
      try { rec = JSON.parse(line); } catch { continue; }
      if (!ACTIVITY_RECORD_TYPES.has(rec?.type) || !rec.timestamp) continue;
      // The Desktop app "resumes" a session it finds after a restart by appending
      // a synthetic pair — user "Continue from where you left off." (isMeta) and
      // assistant "No response requested." (model "<synthetic>") — without a model
      // turn. 2026-09-18 15:36: that pair kept a run dead since 01:24 "alive".
      if (rec.isMeta === true || rec.message?.model === '<synthetic>') continue;
      const t = Date.parse(rec.timestamp);
      if (Number.isFinite(t)) return t;
    }
    return fstatSync(fd).mtimeMs;
  } catch {
    return null;
  } finally {
    try { closeSync(fd); } catch { /* already closed */ }
  }
}
export function newestActivity(dir, sid = null) {
  let newest = null;
  const consider = (p) => { const t = transcriptActivity(p); if (t !== null && (newest === null || t > newest)) newest = t; };
  const subagentsOf = (id) => {
    const d = join(dir, id, 'subagents');
    if (!existsSync(d)) return;
    for (const f of readdirSync(d)) if (f.endsWith('.jsonl')) consider(join(d, f));
  };
  if (!existsSync(dir)) return null;
  if (sid) {
    consider(join(dir, `${sid}.jsonl`));
    subagentsOf(sid);
    return newest;
  }
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.jsonl')) { consider(join(dir, f)); subagentsOf(f.slice(0, -6)); }
  }
  return newest;
}
/** Pure verdict: is a lock started at `startedAt` dead, given the holder's newest transcript write? */
export function runIsDead({ startedAt, newest, now, graceMin = RUN_LOCK_GRACE_MIN, deadMin = RUN_DEAD_MIN }) {
  if (now - startedAt < graceMin * 60_000) return false;
  if (newest === null) return true; // never wrote a line after the grace period
  return now - newest > deadMin * 60_000;
}
function deadLock(hb, now) {
  const startedAt = Date.parse(hb.run_started_at);
  const run = readRunSession();
  // Only trust the recorded session when it belongs to THIS lock; a stale file
  // from an older run would judge the wrong transcript. Otherwise judge the whole
  // checkout: any session writing there keeps the lock (safe direction).
  const sid = run?.sid && run.startedAt === hb.run_started_at ? run.sid : null;
  const { root } = repoRoots();
  // A headless run writes under its runner checkout, an interactive holder under the primary.
  const seen = [root, join(root, '.claude', 'worktrees', RUNNER_NAME)].map((r) => newestActivity(transcriptDirFor(r), sid)).filter((t) => t !== null);
  const newest = seen.length ? Math.max(...seen) : null;
  const dead = runIsDead({ startedAt, newest, now });
  return { dead, sid, newest, idleMin: newest === null ? null : Math.round((now - newest) / 60_000) };
}

async function stampHeartbeat({ note, next, state, keepRunning }) {
  const stateExpr = keepRunning
    ? `case when routine_heartbeat.state = 'running' and routine_heartbeat.run_started_at > now() - interval '${RUN_LOCK_MAX_MIN} minutes'
              and (routine_heartbeat.run_finished_at is null or routine_heartbeat.run_finished_at < routine_heartbeat.run_started_at)
         then 'running' else ${q(state)} end`
    : q(state);
  await sql(`insert into public.routine_heartbeat (id, last_seen_at, note, next_run_at, state, updated_at)
    values (${q(HEARTBEAT_ID)}, now(), ${q(note)}, ${next ? q(next.toISOString()) : 'null'}, ${q(state)}, now())
    on conflict (id) do update set last_seen_at = now(), note = excluded.note,
      next_run_at = coalesce(excluded.next_run_at, routine_heartbeat.next_run_at),
      state = ${stateExpr}, updated_at = now()`);
}

function repoRoots() {
  const root = resolve(flag('repo', process.cwd()));
  return { root, worktrees: join(root, '.claude', 'worktrees'), parent: resolve(root, '..') };
}
/** True when a worktree for this item exists and its git activity is younger than WORKTREE_LIVE_MIN. */
function worktreeLive(shortId, now) {
  const { worktrees, parent } = repoRoots();
  const candidates = [];
  for (const base of [worktrees, parent]) {
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      if (name.startsWith(`scfb-${shortId}`) || name.startsWith(`feedback-${shortId}`)) candidates.push(join(base, name));
    }
  }
  for (const dir of candidates) {
    try {
      // Capped like the token read: a git call stuck on a lock must not outlast the watcher's kill.
      const git = (args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true, timeout: GIT_TIMEOUT_MS }).trim();
      const last = Number(git(['log', '-1', '--format=%ct'])) * 1000;
      if (now - last < WORKTREE_LIVE_MIN * 60_000) return dir;
      const dirty = git(['status', '--porcelain']);
      if (dirty && now - statSync(dir).mtimeMs < WORKTREE_LIVE_MIN * 60_000) return dir;
    } catch { /* not a git dir any more — nothing live here */ }
  }
  return null;
}
async function reap(now, dryRun) {
  const stale = await sql(`select id from public.admin_feedback
    where status = 'in_progress' and ship_ref is null
      and processed_at < now() - interval '${STALE_CLAIM_MIN} minutes'`);
  const reaped = [], skippedLive = [];
  for (const { id } of stale) {
    const live = worktreeLive(id.slice(0, 8), now);
    if (live) { skippedLive.push({ id, worktree: live }); continue; }
    if (!dryRun) {
      await sql(`update public.admin_feedback set status = 'open',
        processing_note = 'auto-reopened: in_progress claim went stale (interrupted run) — resuming',
        processed_at = now() where id = ${q(id)} and status = 'in_progress' and ship_ref is null`);
    }
    reaped.push(id);
  }
  return { reaped, skippedLive };
}
const LAST_MSG = `join lateral (select is_system, created_at from public.admin_feedback_messages m
    where m.feedback_id = f.id order by m.created_at desc limit 1) last on true`;
async function counts() {
  const base = `select
    (select count(*) from public.admin_feedback where status = 'open' and triaged) as a,
    (select count(*) from public.admin_feedback f ${LAST_MSG} where f.status = 'needs_input' and last.is_system = false) as b,
    (select count(*) from public.admin_feedback where status = 'in_progress' and ship_ref is not null) as c,
    (select count(*) from public.admin_feedback f ${LAST_MSG} where f.status = 'shipped' and last.is_system = false
        and last.created_at > coalesce(f.shipped_at, f.processed_at, f.created_at)) as d,
    (select count(*) from public.admin_feedback f ${LAST_MSG} where f.status = 'in_progress' and f.ship_ref is not null and last.is_system = false) as e,
    (select count(*) from public.admin_feedback where status = 'open' and not triaged) as untriaged,
    (select count(*) from public.admin_feedback where status = 'in_progress' and ship_ref is null) as bare_in_progress`;
  let row;
  try {
    row = (await sql(`${base}, (select count(*) from public.admin_feedback where status = 'shipped' and review_reply_pending) as f`))[0];
  } catch (e) {
    // Migration 20260913131500 not applied yet — everything else still counts.
    row = { ...(await sql(base))[0], f: null };
  }
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null ? null : Number(v)]));
}
const actionable = (c) => (c.a ?? 0) + (c.b ?? 0) + (c.d ?? 0) + (c.e ?? 0) + (c.f ?? 0);

function emit(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

// ---------------------------------------------------------------- commands
async function check() {
  const now = flag('now') ? Date.parse(flag('now')) : Date.now();
  const next = nextRunAt(now);
  const inRun = has('in-run');
  const dryRun = has('dry-run');

  await step('token', async () => accessToken());
  const hb = await step('heartbeat', () => (dryRun ? readHeartbeat() : touchHeartbeat(next)));
  let lockReaped = null;
  if (!inRun && lockHeldBy(hb, now)) {
    const liveness = deadLock(hb, now);
    if (!liveness.dead) {
      const note = 'running';
      if (!dryRun) await stampHeartbeat({ note, next, state: 'running', keepRunning: true });
      log(`another run holds the lock since ${hb.run_started_at} (session ${liveness.sid ?? 'unknown'} wrote ${liveness.idleMin ?? '?'} min ago) — nothing to do`);
      return emit({ verdict: 'running', lockedSince: hb.run_started_at, holderIdleMin: liveness.idleMin, nextRunAt: next.toISOString() });
    }
    // The holder stopped writing: app quit, crash, usage limit. Release the lock now;
    // its claims go through the normal reaper below (worktree liveness applies).
    lockReaped = { since: hb.run_started_at, sid: liveness.sid, idleMin: liveness.idleMin };
    if (!dryRun) {
      await sql(`update public.routine_heartbeat
        set state = 'idle', run_finished_at = now(), note = 'lock-reaped:dead-session', updated_at = now()
        where id = ${q(HEARTBEAT_ID)} and state = 'running' and run_started_at = ${q(hb.run_started_at)}`);
      clearRunSession();
    }
    log(`lock held since ${hb.run_started_at} by a DEAD run (session ${liveness.sid ?? 'unknown'}, last write ${liveness.idleMin ?? 'never'} min ago) — released`);
  }

  const reaperResult = await step('reap', () => reap(now, dryRun));
  if (lockReaped) reaperResult.lockReaped = lockReaped;
  const c = await step('counts', () => counts());
  const work = actionable(c);

  const verdict = work > 0 ? 'work' : 'idle';
  const note = work > 0 ? `work:${work}` : 'queue-empty';
  if (!dryRun && !inRun) await stampHeartbeat({ note, next, state: 'idle', keepRunning: false });
  if (!dryRun && inRun) await stampHeartbeat({ note: 'running', next, state: 'running', keepRunning: false });
  log(`${verdict}: open(a)=${c.a} answered(b)=${c.b} holds(c)=${c.c} continuations(d)=${c.d} answeredHolds(e)=${c.e} replyPending(f)=${c.f ?? '–'} untriaged=${c.untriaged} bareInProgress=${c.bare_in_progress}; reaped=${reaperResult.reaped.length} liveSkipped=${reaperResult.skippedLive.length}`);
  return emit({ verdict, counts: c, actionable: work, ...reaperResult, nextRunAt: next.toISOString() });
}

async function startRun() {
  const note = flag('note', 'running');
  const rows = await sql(`update public.routine_heartbeat
    set state = 'running', run_started_at = now(), run_finished_at = null, note = ${q(note)}, updated_at = now()
    where id = ${q(HEARTBEAT_ID)}
      and not (state = 'running' and run_started_at > now() - interval '${RUN_LOCK_MAX_MIN} minutes'
               and (run_finished_at is null or run_finished_at < run_started_at))
    returning run_started_at`);
  const acquired = rows.length === 1;
  const sid = flag('session') || process.env.CLAUDE_CODE_SESSION_ID || null;
  if (acquired) recordRunSession(sid, rows[0].run_started_at);
  log(acquired ? `run lock acquired at ${rows[0].run_started_at} (session ${sid ?? 'unknown'})` : 'run lock is held by another run — do NOT claim anything');
  emit({ acquired, runStartedAt: rows[0]?.run_started_at ?? null, session: acquired ? sid : undefined });
  if (!acquired) process.exitCode = 1;
}

async function endRun() {
  const state = flag('state', 'idle');
  if (!['idle', 'paused'].includes(state)) throw new Error('--state must be idle|paused');
  const note = flag('note', state === 'paused' ? 'paused-usage-limit' : 'queue-empty');
  const next = nextRunAt();
  await sql(`update public.routine_heartbeat
    set state = ${q(state)}, run_finished_at = now(), note = ${q(note)}, next_run_at = ${q(next.toISOString())}, last_seen_at = now(), updated_at = now()
    where id = ${q(HEARTBEAT_ID)}`);
  clearRunSession();
  log(`run lock released → ${state} (${note})`);
  emit({ released: true, state, note, nextRunAt: next.toISOString() });
}

async function heartbeat() {
  const note = flag('note', 'running');
  const next = nextRunAt();
  await stampHeartbeat({ note, next, state: 'running', keepRunning: true });
  emit({ stamped: true, note, nextRunAt: next.toISOString() });
}

async function runSql() {
  let query = flag('query');
  const file = flag('file');
  if (!query && file) query = readFileSync(file, 'utf8');
  if (!query && !process.stdin.isTTY) query = readFileSync(0, 'utf8');
  query = (query || '').trim();
  if (!query) throw new Error('sql: pass --file <path.sql>, --query "<sql>" or pipe the statement on stdin');
  const rows = await sql(query);
  log(`sql: ${Array.isArray(rows) ? rows.length : 0} row(s)`);
  emit(rows);
}

// ---------------------------------------------------------------- concepts
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONCEPT_URL_BASE = 'https://versecompanion-alpha.vercel.app/concept/';
/**
 * Dollar-quote a literal for SQL. The html is hundreds of KB of arbitrary
 * text (quotes, backslashes, `$$` inside the engine), so a quote-doubling
 * escape is fragile; a dollar tag with a random suffix cannot occur in it —
 * and if it did, the loop below picks another one.
 */
function dq(s) {
  let tag;
  do { tag = '$c' + Math.random().toString(36).slice(2, 10) + '$'; } while (s.includes(tag));
  return tag + s + tag;
}
async function conceptPublish() {
  const file = flag('file');
  const title = flag('title');
  const feedback = flag('feedback');
  const id = flag('id');
  if (!file || !title) throw new Error('concept-publish: --file <html> and --title "<t>" are required');
  if (feedback && !UUID_RE.test(feedback)) throw new Error('concept-publish: --feedback must be a uuid');
  if (id && !UUID_RE.test(id)) throw new Error('concept-publish: --id must be a uuid');
  const html = readFileSync(resolve(file), 'utf8');
  if (!/<html[\s>]/i.test(html) || !/<head[\s>]/i.test(html)) throw new Error('concept-publish: file is not a full html document');
  let rows;
  if (id) {
    rows = await sql(`update public.concept_pages
      set html = ${dq(html)}, title = ${q(title)}, reload_counter = reload_counter + 1
        ${feedback ? `, feedback_id = ${q(feedback)}` : ''}
      where id = ${q(id)}
      returning id, reload_counter`);
    if (!rows.length) throw new Error(`concept-publish: no concept_pages row with id ${id}`);
  } else {
    rows = await sql(`insert into public.concept_pages (feedback_id, title, html)
      values (${feedback ? q(feedback) : 'null'}, ${q(title)}, ${dq(html)})
      returning id, reload_counter`);
  }
  const row = rows[0];
  log(`concept ${id ? 'republished' : 'published'}: ${row.id} (${html.length} chars, reload_counter=${row.reload_counter})`);
  emit({ id: row.id, url: CONCEPT_URL_BASE + row.id, reloadCounter: row.reload_counter });
}
async function conceptRead() {
  const id = flag('id');
  if (!id || !UUID_RE.test(id)) throw new Error('concept-read: --id <uuid> is required');
  const rows = await sql(`select id, title, feedback_id, decisions, submitted_at, processed_at, reload_counter
    from public.concept_pages where id = ${q(id)}`);
  if (!rows.length) throw new Error(`concept-read: no concept_pages row with id ${id}`);
  const row = rows[0];
  if (has('mark-processed')) {
    const upd = await sql(`update public.concept_pages set processed_at = now()
      where id = ${q(id)} returning processed_at`);
    row.processed_at = upd[0]?.processed_at ?? row.processed_at;
    log(`concept ${id}: processed_at stamped`);
  }
  const submitted = row.decisions && row.decisions.submitted === true;
  log(`concept ${id}: ${submitted ? 'SUBMITTED ' + row.submitted_at : 'not submitted yet'}${row.processed_at ? ', processed ' + row.processed_at : ''}`);
  emit(row);
}

// ---------------------------------------------------------------- attachments
const FEEDBACK_BUCKET = 'feedback-images';
/**
 * Object path inside the `feedback-images` bucket for what a feedback body
 * carries — the public object URL (the stable identifier the app stores) or a
 * bare `<uid>/<name>.<ext>` path. Returns null for anything else: another
 * bucket, a traversal (`..`), a leading slash, an empty input.
 */
export function feedbackObjectPath(input) {
  let raw = String(input ?? '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    let url;
    try { url = new URL(raw); } catch { return null; }
    const marker = `/storage/v1/object/public/${FEEDBACK_BUCKET}/`;
    if (!url.pathname.startsWith(marker)) return null;
    raw = url.pathname.slice(marker.length);
  } else {
    raw = raw.split(/[?#]/)[0];
  }
  let path;
  try { path = decodeURIComponent(raw); } catch { return null; }
  if (!path || path.startsWith('/') || path.includes('\\')) return null;
  const parts = path.split('/');
  if (parts.length < 2 || parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  return path;
}

/** Service key from the Management API — kept in memory, never printed. */
export async function serviceKey() {
  if (!TOKEN) TOKEN = resolveToken();
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/api-keys?reveal=true`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  if (!res.ok) throw new Error(`api-keys HTTP ${res.status}`);
  const keys = await res.json();
  const list = Array.isArray(keys) ? keys : [];
  const hit = list.find((k) => k?.name === 'service_role' && k?.api_key) ?? list.find((k) => k?.type === 'secret' && k?.api_key);
  if (!hit) throw new Error('attachment: no service_role / secret key returned by the Management API');
  return hit.api_key;
}

async function attachment() {
  const input = flag('url');
  const path = feedbackObjectPath(input);
  if (!path) throw new Error('attachment: --url must be a feedback-images public URL or <uid>/<file>');
  const key = await serviceKey();
  const res = await fetch(
    `https://${PROJECT_REF}.supabase.co/storage/v1/object/authenticated/${FEEDBACK_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`,
    { headers: { Authorization: `Bearer ${key}`, apikey: key } },
  );
  if (!res.ok) throw new Error(`attachment: download HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const dir = resolve(flag('out') || join(tmpdir(), 'sc-feedback-attachments'));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, basename(path));
  writeFileSync(file, bytes);
  const contentType = res.headers.get('content-type') ?? null;
  log(`attachment: ${path} → ${file} (${bytes.length} bytes)`);
  emit({ path, file, bytes: bytes.length, contentType });
}

const handlers = { check, 'start-run': startRun, 'end-run': endRun, heartbeat, sql: runSql, 'concept-publish': conceptPublish, 'concept-read': conceptRead, attachment };
// Only dispatch when run as a script — the liveness helpers are imported by the tests.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) try {
  const h = handlers[cmd];
  if (!h) throw new Error(`unknown command ${cmd}`);
  await h();
} catch (err) {
  log(`ERROR ${err.message}`);
  // Fail-open marker: the prompt falls back to the manual path. Try to leave an
  // honest note; if even that fails the panel simply ages out to red.
  try { if (cmd === 'check' && !has('dry-run')) await sql(`update public.routine_heartbeat set note = 'gate-error', updated_at = now() where id = ${q(HEARTBEAT_ID)}`); } catch { /* nothing more to do */ }
  emit({ verdict: 'error', error: String(err.message).slice(0, 200) });
  // exitCode, not process.exit(): on Windows an immediate exit while the failed
  // fetch's socket is still closing trips a libuv assertion (abort, exit 127)
  // and the promised "exit 2" never reaches the caller.
  process.exitCode = 2;
}
