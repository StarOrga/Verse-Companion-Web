import type { FeedbackMessage, FeedbackRow } from '../../admin/feedback/feedback.types';
import { feedbackBucket, median, timeOf } from '../../admin/feedback/feedback.types';
import type { PanelTopic } from './panel-topics';

/**
 * What is on its way to an empty „Team ist dran“ tab, and when it is worth looking again (#558).
 * Pure, no Angular: every function takes `now`.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How far back the finished topics count: the routine's speed changes from month to month. */
export const HISTORY_MS = 30 * DAY;
/** Below this many finished topics their median says nothing. */
export const MIN_SAMPLE = 8;
/** At least this many topics must have taken longer than this one already has, else it counts as overdue. */
const MIN_LONGER = 3;
/** An overdue topic is worth a look again after half the usual time, never sooner than this. */
const OVERDUE_MIN_MS = 30 * MINUTE;
/** Shipped, its delivery is still being checked: a matter of minutes. */
const DELIVERY_MS = 15 * MINUTE;

type Threads = ReadonlyMap<string, readonly FeedbackMessage[]>;

/** How long one finished topic took. */
export interface WorkSpan {
  complex: boolean;
  ms: number;
}

/**
 * When the routine could start on a topic: it was filed, or a person last wrote in its thread. A
 * topic sent back weeks after its first ship starts anew here, so the overwritten `shipped_at` does
 * not make it look weeks slow. `before`: only what was written until then.
 */
export function workStart(row: Pick<FeedbackRow, 'created_at'>, thread: readonly FeedbackMessage[] | undefined, before = Infinity): number {
  let start = timeOf(row.created_at);
  for (const m of thread ?? []) {
    const at = timeOf(m.created_at);
    if (!m.is_system && at > start && at < before) start = at;
  }
  return start;
}

/** How long the topics shipped in the last 30 days took, from {@link workStart} to the ship. */
export function workSpans(rows: readonly FeedbackRow[], threads: Threads, now: number): WorkSpan[] {
  const spans: WorkSpan[] = [];
  for (const row of rows) {
    const shipped = timeOf(row.shipped_at);
    if (!shipped || shipped > now || now - shipped > HISTORY_MS) continue;
    const ms = shipped - workStart(row, threads.get(row.id), shipped);
    if (ms > 0) spans.push({ complex: !!row.complex, ms });
  }
  return spans;
}

/**
 * How much longer a topic will likely take: of the finished topics of its kind (complex or not) that
 * took longer than this one already has, the median, minus that time. Too few of its kind: all
 * topics; too few at all: null. Never below zero, also for a topic that outlasts them all.
 */
export function remainingMs(elapsed: number, complex: boolean, spans: readonly WorkSpan[]): number | null {
  const kind = spans.filter((s) => s.complex === complex);
  const pool = (kind.length >= MIN_SAMPLE ? kind : spans).map((s) => s.ms);
  if (pool.length < MIN_SAMPLE) return null;
  const longer = pool.filter((ms) => ms > elapsed);
  if (longer.length >= MIN_LONGER) return median(longer)! - elapsed;
  return Math.max(OVERDUE_MIN_MS, median(pool)! / 2);
}

export interface NextUp {
  /** The routine is on them. */
  working: number;
  /** Waiting for the routine to start. */
  queued: number;
  /** Their author was asked something: not with the routine, no estimate. */
  asked: number;
  /** The ones with the routine: those in work first, then by when they are likely done. */
  topics: PanelTopic[];
  /** Until the first of them is likely here; null without enough finished topics to tell. */
  remaining: number | null;
}

/** The topics on their way, for one group of authors (`TopicFiler.key`) or everyone (null). */
export function nextUp(topics: readonly PanelTopic[], threads: Threads, spans: readonly WorkSpan[], group: string | null, now: number): NextUp {
  const out: NextUp = { working: 0, queued: 0, asked: 0, topics: [], remaining: null };
  const coming: { topic: PanelTopic; left: number | null }[] = [];
  for (const topic of topics) {
    const row = topic.row;
    if (!row || (topic.station !== 'received' && topic.station !== 'in_progress') || (group && topic.filer?.key !== group)) continue;
    const thread = threads.get(row.id);
    if (feedbackBucket(row, thread) === 'awaiting_author') {
      out.asked += 1;
      continue;
    }
    const working = topic.station === 'in_progress';
    if (working) out.working += 1;
    else out.queued += 1;
    const left = working && row.status === 'shipped' ? DELIVERY_MS : remainingMs(Math.max(0, now - workStart(row, thread)), !!row.complex, spans);
    coming.push({ topic, left });
  }
  const rank = (c: (typeof coming)[number]) => (c.topic.station === 'in_progress' ? 0 : 1);
  coming.sort((a, b) => rank(a) - rank(b) || (a.left ?? 0) - (b.left ?? 0));
  out.topics = coming.map((c) => c.topic);
  const left = coming.flatMap((c) => (c.left === null ? [] : [c.left]));
  if (left.length) out.remaining = Math.min(...left);
  return out;
}

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** When to look again, and how exactly that may be said. */
export interface LookAgain {
  at: Date;
  /** `clock` = "gegen 16:30"; further away only the part of the day is honest. */
  say: 'clock' | 'today' | 'tomorrow' | 'later';
  part: DayPart;
}

/** Up to here a clock time is said, beyond it the part of the day. */
const CLOCK_MS = 6 * HOUR;
/** Whoever looks now is still up for this long; later than that, the night is skipped. */
const AWAKE_MS = 2 * HOUR;
const NIGHT_FROM = 23;
const MORNING = 9;
const NIGHT_TO = 8;

/** Rounded up to the next half hour, in the reader's own time zone; a night hour becomes nine in the morning. */
export function lookAgain(now: number, remaining: number): LookAgain {
  const at = new Date(now + Math.max(remaining, 10 * MINUTE));
  at.setMinutes(Math.ceil((at.getMinutes() + (at.getSeconds() || at.getMilliseconds() ? 1 : 0)) / 30) * 30, 0, 0);
  if (at.getTime() - now > AWAKE_MS && (at.getHours() >= NIGHT_FROM || at.getHours() < NIGHT_TO)) {
    if (at.getHours() >= NIGHT_FROM) at.setDate(at.getDate() + 1);
    at.setHours(MORNING, 0, 0, 0);
  }
  const part: DayPart = at.getHours() < 12 ? 'morning' : at.getHours() < 18 ? 'afternoon' : 'evening';
  if (at.getTime() - now <= CLOCK_MS) return { at, say: 'clock', part };
  const days = Math.round((startOfDay(at) - startOfDay(new Date(now))) / DAY);
  return { at, say: days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'later', part };
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
