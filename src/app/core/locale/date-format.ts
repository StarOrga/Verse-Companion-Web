import type { DateOrder, RegionCode } from './locale.types';
import { dateOrderForRegion, usesTwelveHourClock } from './region.data';

/**
 * The app's single date renderer.
 *
 * The owner's spec (concept 20261129-0440, Etappe D; it replaces the earlier
 * slash form of feedback 38b3d25a): **the month written out**, in the written
 * form the language uses, fields in the order the user's region reads dates:
 *
 * | region order | example (de)         | example (en)         |
 * |--------------|----------------------|----------------------|
 * | `dmy`        | `30. September 2026` | `30 September 2026`  |
 * | `mdy`        | `September 30, 2026` | `September 30, 2026` |
 * | `ymd`        | `2026 September 30`  | `2026 September 30`  |
 *
 * The month NAME comes from the language (`Juli` vs `July`), the ORDER comes
 * from the region — the two axes stay independent. Where the language's own
 * written form already reads in the region's order (de-DE, en-US, en-GB) ICU's
 * form is used as is; otherwise the fields are re-ordered into a plain form.
 *
 * Timestamps append the clock behind a comma: `29. November 2026, 03:13` /
 * `November 29, 2026, 3:13 AM`. The 12- vs 24-hour choice is regional and
 * pinned by `usesTwelveHourClock()` rather than left to ICU, so a `de-US`
 * pairing renders predictably.
 */

export type ScDateStyle =
  /** Calendar date only — the default. */
  | 'date'
  /** Calendar date + clock. */
  | 'datetime'
  /** Clock only (no calendar fields). */
  | 'time';

/** Anything a call site realistically holds: ISO string, epoch ms, or Date. */
export type ScDateInput = string | number | Date | null | undefined;

export interface ScDateFormatOptions {
  /** UI language — drives the month name. */
  readonly language: string;
  /** ISO 3166-1 alpha-2 region — drives field order and the clock. */
  readonly region: RegionCode;
  readonly style?: ScDateStyle;
}

/** Separates the calendar date from the clock. Punctuation, not copy — identical in every language. */
const DATE_TIME_SEPARATOR = ', ';

/** Parses whatever a call site holds into a valid `Date`, or `null`. */
export function toDateOrNull(value: ScDateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;
  // A bare calendar date (`2026-12-04`, a patch or release day) is that day where the reader is:
  // `new Date()` reads it as UTC midnight, which shows the day before west of Greenwich.
  const day = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  const d = day ? new Date(+day[1], +day[2] - 1, +day[3]) : value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// `Intl.DateTimeFormat` construction is the expensive part; the same handful of
// locale/style combinations is used thousands of times per page.
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  const cached = formatterCache.get(key);
  if (cached) return cached;
  let made: Intl.DateTimeFormat;
  try {
    made = new Intl.DateTimeFormat(locale, options);
  } catch {
    // Malformed tag (e.g. a region code the runtime rejects) — English is a
    // readable fallback and never throws.
    made = new Intl.DateTimeFormat('en', options);
  }
  formatterCache.set(key, made);
  return made;
}

function part(parts: readonly Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) {
  return parts.find((p) => p.type === type)?.value ?? '';
}

/** `30. September 2026` / `September 30, 2026` — month written out, fields in the region's order. */
export function formatScCalendarDate(date: Date, language: string, region: RegionCode): string {
  const parts = formatter(intlLocaleOf(language, region), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(date);
  const order = dateOrderForRegion(region);
  const fields = parts.filter((p) => p.type === 'day' || p.type === 'month' || p.type === 'year');
  if (fields.map((p) => p.type[0]).join('') === order) return parts.map((p) => p.value).join('');
  // The language's own written form reads in another order (de-US, en-JP):
  // keep its words, put them in the region's order.
  const dayAt = parts.findIndex((p) => p.type === 'day');
  const dayDot = parts[dayAt + 1]?.type === 'literal' && parts[dayAt + 1].value.startsWith('.') ? '.' : '';
  return orderedFields(order, part(parts, 'day'), part(parts, 'month'), part(parts, 'year'), dayDot);
}

/**
 * `13. Oktober 2026, 18:14` / `October 13, 2026, 6:14 PM` — the same as `formatScDate(…, 'datetime')`,
 * kept as a named entry point for running prose (Holotisch patch line, round-7 E2).
 */
export function formatScLongDateTime(value: ScDateInput, language: string, region: RegionCode): string {
  return formatScDate(value, { language, region, style: 'datetime' });
}

/**
 * `31.07.` / `07/31` — the numeric short form, for places where a spelled-out
 * month physically cannot fit: chart axis ticks and other few-pixel labels.
 *
 * The spelled-out month is the admin's stated preference and `formatScCalendarDate`
 * is the default everywhere; this is the documented exception, not an
 * alternative. ICU already orders the two fields per region, so the tag from
 * `intlLocaleOf()` is enough — no manual reordering needed.
 */
export function formatScCompactDate(date: Date, language: string, region: RegionCode): string {
  return formatter(intlLocaleOf(language, region), {
    day: '2-digit',
    month: '2-digit',
  }).format(date);
}

/** The month name alone (`Juli` / `July`), in the UI language. */
export function formatScMonthName(date: Date, language: string, region: RegionCode): string {
  return formatter(intlLocaleOf(language, region), { month: 'long' }).format(date);
}

/** `03:13` (24h regions) or `3:13 AM` (12h regions, hour unpadded). */
export function formatScTime(date: Date, language: string, region: RegionCode): string {
  const twelve = usesTwelveHourClock(region);
  return formatter(intlLocaleOf(language, region), {
    hour: twelve ? 'numeric' : '2-digit',
    minute: '2-digit',
    hour12: twelve,
  }).format(date);
}

/** The BCP-47 tag handed to `Intl` for a language/region pair. */
export function intlLocaleOf(language: string, region: RegionCode): string {
  const lang = (language || 'en').split(/[-_]/)[0].toLowerCase();
  const reg = (region || '').toUpperCase();
  return /^[A-Z]{2}$/.test(reg) ? `${lang}-${reg}` : lang;
}

function orderedFields(order: DateOrder, day: string, month: string, year: string, dayDot: string): string {
  switch (order) {
    case 'mdy':
      return `${month} ${day}, ${year}`;
    case 'ymd':
      return `${year} ${month} ${day}`;
    default:
      return `${day}${dayDot} ${month} ${year}`;
  }
}

/**
 * The app-wide date formatter. Returns `''` for missing or unparseable input,
 * so templates can drop the value in unguarded exactly like Angular's
 * `DatePipe` did.
 */
export function formatScDate(value: ScDateInput, options: ScDateFormatOptions): string {
  const date = toDateOrNull(value);
  if (!date) return '';
  const { language, region, style = 'date' } = options;
  if (style === 'time') return formatScTime(date, language, region);
  const calendar = formatScCalendarDate(date, language, region);
  if (style === 'date') return calendar;
  return `${calendar}${DATE_TIME_SEPARATOR}${formatScTime(date, language, region)}`;
}

/**
 * The coarse "how long ago" buckets the admin panel labels a topic with
 * (feedback 9a65a040): a card says *heute* / *gestern* / *letzte Woche* and
 * carries the exact timestamp in its tooltip, because a scanning reader wants
 * the age, not the calendar.
 *
 * `null` means "no bucket fits" — a future date, or an unparseable one. Call
 * sites fall back to the absolute date, which is never wrong.
 */
export type ScRelativeDayBucket = 'today' | 'yesterday' | 'lastWeek' | 'lastMonth' | 'earlier';

const DAY_MS = 86_400_000;

/** Local midnight of `date`, so the buckets follow calendar days, not 24h spans. */
function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * Which bucket `value` falls into, relative to `now` (default: the current
 * clock). Boundaries are calendar days in the viewer's own timezone — 23:59
 * yesterday is *gestern*, not "22 hours ago".
 */
export function relativeDayBucket(value: ScDateInput, now: ScDateInput = new Date()): ScRelativeDayBucket | null {
  const date = toDateOrNull(value);
  const ref = toDateOrNull(now);
  if (!date || !ref) return null;
  const days = Math.round((startOfLocalDay(ref) - startOfLocalDay(date)) / DAY_MS);
  if (days < 0) return null;
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days <= 7) return 'lastWeek';
  if (days <= 31) return 'lastMonth';
  return 'earlier';
}
