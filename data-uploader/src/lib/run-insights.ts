/**
 * What stood out in one finished step — the "say it yourself" half of the run
 * telemetry (numbers per step: `run-metrics.ts`).
 *
 * A step duration alone answers "was it slow", never "what was slow and why".
 * This module looks at everything the step reported while it ran and names the
 * few things worth a look, each as one `uploader_finding`:
 *
 *  - `slow_item`     one ship / outline / model took far longer than usual,
 *                    with the step inside it that took the time
 *  - `slow_step`     the whole step took far longer than its own last runs
 *  - `power_unused`  the operator allowed much more power than the step used,
 *                    with the reason (`limited_by`)
 *  - `repeat_work`   it built many things and nothing new came out of it
 *  - `warning` / `error`  log lines grouped by their wording, with a count
 *
 * "Usual" is this PC's own history (`RunHistory`, a small local file), so a
 * slow PC is compared with itself. Never one event per object: the statistics
 * stay here, {@link MAX_FINDINGS} caps what a step may send.
 *
 * WHAT IS SENT: numbers, fixed vocabulary, class names out of the game files
 * (`AEGS_Gladius`) and the wording of the uploader's own log lines with names,
 * numbers and paths taken out. Never a path or anything the operator typed.
 *
 * Pure (no Electron, no clock, no disk).
 */

import type { UsageInput } from './telemetry.js';
import type { PowerSummary } from './power-meter.js';
import { diagnosticLevelOf, redactHome, type DiagnosticEvent, type DiagnosticLevel } from './job-diagnostics.js';

export const FINDING_METRIC = 'uploader_finding';

/** Most findings one step may send, and how many of each sort. */
export const MAX_FINDINGS = 12;
const MAX_SLOW_ITEMS = 5;
const MAX_LOG_GROUPS = 5;

// ── objects ─────────────────────────────────────────────────────────────────

/** The sidecar's `item` event (`python/sc_extract/events.py`). */
export interface ItemEvent {
  type: string;
  kind?: unknown;
  name?: unknown;
  ms?: unknown;
  steps?: unknown;
  /** Files it wrote that were not there before; only from builds that can tell. */
  fresh?: unknown;
}

export interface BuiltItem {
  kind: string;
  name: string;
  ms: number;
  /** The step inside the object that took the most time, when it reported any. */
  step: string | null;
  stepMs: number | null;
}

const NAME = /^[A-Za-z0-9_.@-]{1,80}$/;
/** Kept per kind for the comparison; the durations of all of them stay as bare numbers. */
const KEEP_SLOWEST = 60;

interface KindStats {
  ms: number[];
  slowest: BuiltItem[];
}

export class ItemStats {
  private readonly kinds = new Map<string, KindStats>();
  private readonly steps = new Map<string, number>();
  /** Builds that said whether something new came out, and those where nothing did. */
  judged = 0;
  same = 0;
  sameMs = 0;

  /** Feed one sidecar event; anything but a well-formed `item` is ignored. */
  add(ev: ItemEvent): void {
    if (ev.type !== 'item') return;
    const { kind, name, ms } = ev;
    if (typeof kind !== 'string' || !NAME.test(kind) || typeof name !== 'string' || !NAME.test(name)) return;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return;
    if (typeof ev.fresh === 'number') {
      this.judged += 1;
      if (ev.fresh === 0) {
        this.same += 1;
        this.sameMs += Math.round(ms);
      }
    }
    let step: string | null = null;
    let stepMs: number | null = null;
    if (ev.steps && typeof ev.steps === 'object') {
      for (const [k, v] of Object.entries(ev.steps as Record<string, unknown>)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        this.steps.set(k, (this.steps.get(k) ?? 0) + v);
        if (stepMs === null || v > stepMs) {
          step = k.slice(0, 40);
          stepMs = Math.round(v);
        }
      }
    }
    const stats = this.kinds.get(kind) ?? { ms: [], slowest: [] };
    this.kinds.set(kind, stats);
    stats.ms.push(ms);
    stats.slowest.push({ kind, name, ms: Math.round(ms), step, stepMs });
    if (stats.slowest.length > KEEP_SLOWEST * 2) this.trim(stats);
  }

  private trim(stats: KindStats): void {
    stats.slowest.sort((a, b) => b.ms - a.ms);
    stats.slowest.length = Math.min(stats.slowest.length, KEEP_SLOWEST);
  }

  get built(): number {
    let n = 0;
    for (const s of this.kinds.values()) n += s.ms.length;
    return n;
  }

  /** Time summed over every object (more than the step's own time when several run at once). */
  get totalMs(): number {
    let t = 0;
    for (const s of this.kinds.values()) for (const v of s.ms) t += v;
    return Math.round(t);
  }

  /** The slowest objects of every kind, slowest first, with that kind's median and count. */
  slowest(): { item: BuiltItem; median: number; count: number }[] {
    const out: { item: BuiltItem; median: number; count: number }[] = [];
    for (const s of this.kinds.values()) {
      this.trim(s);
      const mid = median(s.ms);
      for (const item of s.slowest) out.push({ item, median: mid, count: s.ms.length });
    }
    return out.sort((a, b) => b.item.ms - a.item.ms);
  }

  /** Columns for the step's own event: how many, the usual, the tail and what the time went into. */
  counts(): Record<string, number | string | null> {
    if (this.built === 0) return {};
    const all = [...this.kinds.values()].flatMap((s) => s.ms).sort((a, b) => a - b);
    const top = [...this.steps.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      built: all.length,
      item_median_ms: Math.round(median(all)),
      item_p95_ms: Math.round(all[Math.min(all.length - 1, Math.floor(all.length * 0.95))]!),
      item_max_ms: Math.round(all.at(-1)!),
      top_step: top ? top[0].slice(0, 40) : null,
      top_step_pct: top && this.totalMs > 0 ? Math.round((top[1] / this.totalMs) * 100) : null,
    };
  }
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

// ── log lines ───────────────────────────────────────────────────────────────

export interface LogGroup {
  level: DiagnosticLevel;
  /** The wording with names, numbers and paths taken out — the same for every occurrence. */
  template: string;
  count: number;
  /** Class name, else the game file, of the first occurrence, when the line named one. */
  example: string | null;
}

const MAX_GROUPS = 200;
const MAX_TEMPLATE = 140;

/** `AEGS_Reclaimer (35), …: 12.5 m` → `<name> (#), …: # m` */
export function templateOf(message: string): string {
  return redactHome(message)
    .replace(/[A-Za-z]:[\\/][^\s"'|]*/g, '<path>')
    .replace(/\b(?:Data|Objects|UI|Libs)[\\/][^\s"'|:]+/gi, '<path>')
    .replace(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g, '<name>')
    .replace(/\b[0-9a-f]{16,}\b/gi, '<id>')
    .replace(/\d+(?:[.,]\d+)*/g, '#')
    // A list of names is one name: its length would make every run a new wording.
    .replace(/<name>(?: \([^)]*\))?(?:, <name>(?: \([^)]*\))?)+/g, '<name>, …')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEMPLATE);
}

/** `part Data/…/armor/syfb_helmet_01.cdf: …` is about that file, whatever class names its folders look like. */
function exampleOf(message: string): string | null {
  const file = /\b(?:Data|Objects|UI|Libs)[\\/][^\s"'|:]*?([^\s"'|:\\/.]+)\.\w+/i.exec(message)?.[1];
  return file ?? /\b[A-Z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/.exec(message)?.[0] ?? null;
}

export class LogGroups {
  private readonly groups = new Map<string, LogGroup>();
  warnings = 0;
  errors = 0;

  add(ev: DiagnosticEvent): void {
    const level = diagnosticLevelOf(ev);
    if (!level) return;
    if (level === 'warn') this.warnings += 1;
    else this.errors += 1;
    const message = String(ev.message ?? '');
    const template = templateOf(message);
    const key = `${level}|${template}`;
    const known = this.groups.get(key);
    if (known) {
      known.count += 1;
      return;
    }
    if (!template || this.groups.size >= MAX_GROUPS) return;
    const example = exampleOf(redactHome(message));
    this.groups.set(key, { level, template, count: 1, example: example && NAME.test(example) ? example : null });
  }

  /** Errors before warnings, then by how often. */
  list(): LogGroup[] {
    return [...this.groups.values()].sort(
      (a, b) => Number(b.level === 'error') - Number(a.level === 'error') || b.count - a.count,
    );
  }

  counts(): Record<string, number> {
    return { warnings: this.warnings, errors: this.errors, warning_kinds: this.groups.size };
  }
}

// ── history ─────────────────────────────────────────────────────────────────

/** One earlier run of a step on this PC. */
export interface PastStep {
  ms: number;
  /** Objects really built (0 = the step reported none). */
  built: number;
}

export interface RunHistory {
  v: 1;
  /** `<step>|<preset>` → its last successful runs, oldest first. */
  steps: Record<string, PastStep[]>;
  /** `<kind>/<name>` → how long the object took last time, and when. */
  items: Record<string, { ms: number; at: number }>;
  /** `<step>|<level>|<template>` → how often the line came last time, and in how many runs. */
  logs: Record<string, { count: number; runs: number; at: number }>;
}

const KEEP_STEP_RUNS = 10;
const KEEP_ITEMS = 1500;
const KEEP_LOGS = 400;
/** Objects quicker than this are not remembered one by one. */
const REMEMBER_ITEM_MS = 5_000;

export function emptyHistory(): RunHistory {
  return { v: 1, steps: {}, items: {}, logs: {} };
}

/** A history file's text → history; anything unreadable starts a new one. */
export function parseHistory(text: string | null): RunHistory {
  if (!text) return emptyHistory();
  try {
    const h = JSON.parse(text) as Partial<RunHistory> | null;
    const map = (x: unknown): boolean => !!x && typeof x === 'object' && !Array.isArray(x);
    if (h?.v === 1 && map(h.steps) && map(h.items) && map(h.logs)) return h as RunHistory;
  } catch {
    /* unreadable: start over */
  }
  return emptyHistory();
}

function newest<T extends { at: number }>(rows: Record<string, T>, keep: number): Record<string, T> {
  const all = Object.entries(rows);
  if (all.length <= keep) return rows;
  return Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, keep));
}

// ── the verdict ─────────────────────────────────────────────────────────────

export interface StepReport {
  phase: string;
  /** Only a step that ran to its end is compared with, and added to, the history. */
  ok: boolean;
  durationMs: number;
  items: ItemStats;
  logs: LogGroups;
  power: PowerSummary | null;
  /** New results the step wrote (`undefined` = the step cannot tell). */
  fresh?: number;
}

export interface Finding {
  finding: 'slow_item' | 'slow_step' | 'power_unused' | 'repeat_work' | 'warning' | 'error';
  /** What it is about: a class name, or null for the step as a whole. */
  subject?: string | null;
  item_kind?: string;
  item_ms?: number;
  usual_ms?: number;
  factor?: number;
  /** What `usual_ms` is: this object's last build, or the median of its kind in this run. */
  usual_from?: 'last_run' | 'this_run' | 'last_runs';
  /** The step inside the object, or what held the whole step back. */
  reason?: string | null;
  reason_ms?: number | null;
  message?: string;
  count?: number;
  /** Runs on this PC that had this line, the present one included. */
  runs_seen?: number;
  is_new?: boolean;
}

/** An object is slow from here on, and that many times its usual. */
const SLOW_ITEM_MS = 15_000;
const SLOW_VS_LAST = 2.5;
const SLOW_VS_KIND = 5;
const KIND_MIN = 8;
/** A step is slow from here on, against the median of its last runs. */
const SLOW_STEP_FACTOR = 1.5;
const SLOW_STEP_EXTRA_MS = 2 * 60_000;
const STEP_RUNS_MIN = 3;
/** Below this much building per run the time per object says nothing. */
const PER_ITEM_MIN = 20;
/** Unused power is only worth a word on a long step that was allowed a lot. */
const UNUSED_MIN_MS = 10 * 60_000;
const UNUSED_LIMIT_PCT = 40;
const UNUSED_SHARE_PCT = 40;
const REPEAT_MIN = 100;
const REPEAT_SHARE = 0.8;

const ratio = (a: number, b: number): number => Math.round((a / Math.max(1, b)) * 10) / 10;

function slowItems(r: StepReport, h: RunHistory): Finding[] {
  const out: (Finding & { extra: number })[] = [];
  for (const { item, median: mid, count } of r.items.slowest()) {
    if (item.ms < SLOW_ITEM_MS) continue;
    const last = h.items[`${item.kind}/${item.name}`]?.ms;
    // An object that is always slow was named the first time; from then on it is measured against itself.
    const usual = last ?? (count >= KIND_MIN ? mid : null);
    if (usual === null || item.ms < usual * (last === undefined ? SLOW_VS_KIND : SLOW_VS_LAST)) continue;
    out.push({
      finding: 'slow_item',
      subject: item.name,
      item_kind: item.kind,
      item_ms: item.ms,
      usual_ms: Math.round(usual),
      factor: ratio(item.ms, usual),
      usual_from: last === undefined ? 'this_run' : 'last_run',
      reason: item.step,
      reason_ms: item.stepMs,
      extra: item.ms - usual,
    });
  }
  return out
    .sort((a, b) => b.extra - a.extra)
    .slice(0, MAX_SLOW_ITEMS)
    .map(({ extra: _extra, ...f }) => f);
}

const stepKey = (r: StepReport): string => `${r.phase}|${r.power?.preset ?? 'none'}`;

function slowStep(r: StepReport, h: RunHistory): Finding | null {
  const past = h.steps[stepKey(r)] ?? [];
  if (!r.ok || past.length < STEP_RUNS_MIN) return null;
  const built = r.items.built;
  // A patch that changed much builds much: compare the time per object where both sides have one.
  const comparable = built >= PER_ITEM_MIN ? past.filter((p) => p.built >= PER_ITEM_MIN) : past;
  const perItem = built >= PER_ITEM_MIN && comparable.length >= STEP_RUNS_MIN;
  const usual = perItem ? median(comparable.map((p) => p.ms / p.built)) * built : median(past.map((p) => p.ms));
  if (r.durationMs < usual * SLOW_STEP_FACTOR || r.durationMs - usual < SLOW_STEP_EXTRA_MS) return null;
  return {
    finding: 'slow_step',
    item_ms: Math.round(r.durationMs),
    usual_ms: Math.round(usual),
    factor: ratio(r.durationMs, usual),
    usual_from: 'last_runs',
    reason: r.power?.limitedBy ?? null,
    count: past.length,
  };
}

function unusedPower(r: StepReport): Finding | null {
  const p = r.power;
  if (!p || r.durationMs < UNUSED_MIN_MS) return null;
  if (p.cpuLimitPct < UNUSED_LIMIT_PCT || p.cpuShareOfLimitPct > UNUSED_SHARE_PCT) return null;
  return { finding: 'power_unused', item_ms: Math.round(r.durationMs), reason: p.limitedBy };
}

function repeatWork(r: StepReport): Finding | null {
  const { built, judged, same, sameMs } = r.items;
  // Counted from an interrupted step too: hours of it are the reason to interrupt one.
  if (same >= REPEAT_MIN && same >= judged * REPEAT_SHARE) {
    return { finding: 'repeat_work', count: same, item_ms: sameMs };
  }
  if (!r.ok || r.fresh === undefined || built < REPEAT_MIN || r.fresh > built * 0.05) return null;
  return { finding: 'repeat_work', count: built, item_ms: r.items.totalMs };
}

function logFindings(r: StepReport, h: RunHistory): Finding[] {
  return r.logs.list().slice(0, MAX_LOG_GROUPS).map((g) => {
    const before = h.logs[`${r.phase}|${g.level}|${g.template}`];
    return {
      finding: g.level === 'error' ? ('error' as const) : ('warning' as const),
      subject: g.example,
      message: g.template,
      count: g.count,
      runs_seen: (before?.runs ?? 0) + 1,
      is_new: before === undefined,
    };
  });
}

/** What stood out, most telling first. */
export function findingsOf(r: StepReport, h: RunHistory): Finding[] {
  return [
    repeatWork(r),
    slowStep(r, h),
    unusedPower(r),
    ...slowItems(r, h),
    ...logFindings(r, h),
  ]
    .filter((f): f is Finding => f !== null)
    .slice(0, MAX_FINDINGS);
}

/** The history with this step added. Objects and log lines count from an interrupted step too. */
export function remember(r: StepReport, h: RunHistory, now: number): RunHistory {
  const next: RunHistory = { v: 1, steps: { ...h.steps }, items: { ...h.items }, logs: { ...h.logs } };
  if (r.ok) {
    const key = stepKey(r);
    next.steps[key] = [...(h.steps[key] ?? []), { ms: Math.round(r.durationMs), built: r.items.built }].slice(-KEEP_STEP_RUNS);
  }
  for (const { item } of r.items.slowest()) {
    if (item.ms >= REMEMBER_ITEM_MS) next.items[`${item.kind}/${item.name}`] = { ms: item.ms, at: now };
  }
  for (const g of r.logs.list()) {
    const key = `${r.phase}|${g.level}|${g.template}`;
    next.logs[key] = { count: g.count, runs: (h.logs[key]?.runs ?? 0) + 1, at: now };
  }
  next.items = newest(next.items, KEEP_ITEMS);
  next.logs = newest(next.logs, KEEP_LOGS);
  return next;
}

/** The wire form; `context` is the step's identity, preset and machine columns. */
export function buildFindingMetric(phase: string, f: Finding, context: Record<string, unknown>): UsageInput {
  const detail: Record<string, unknown> = { ...context, phase };
  for (const [k, v] of Object.entries(f)) if (v !== undefined) detail[k] = v;
  return { metric: FINDING_METRIC, value: f.item_ms ?? f.count ?? null, detail };
}
