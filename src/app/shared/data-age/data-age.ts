import { patchLabel } from '../../core/patch-label';

/**
 * The one rule for "how far can I trust this value": game version, age, source, always in this order
 * (docs/features/data-age.md; the desktop app follows the same document in `modules/shared/data-age.js`).
 * Pure, tested in data-age.spec.ts.
 */

/**
 * Who says so: UEX Corp community reports, the game data on VC Web, the game data of the Star Citizen Wiki, or a
 * community collection that ships with the app.
 */
export type DataSource = 'uex' | 'scc-web' | 'sc-wiki' | 'community';

/** What is known about a value, in the order it is shown. */
export interface DataStand {
  /** Game version the value was seen in; null = nobody recorded it. */
  readonly gameVersion: string | null;
  /** When the source last CONFIRMED the value (ISO), never when this browser loaded it; null = unknown. */
  readonly at: string | null;
  readonly source: DataSource;
}

export type DataAgeLevel = 'fresh' | 'older' | 'old';

const DAY_MS = 86_400_000;
/** From here on a value reads "older". */
export const OLDER_AFTER_MS = DAY_MS;
/** From here on a value reads "old" instead. */
export const OLD_AFTER_MS = 7 * DAY_MS;

function timeOf(at: string | null | undefined): number | null {
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) ? t : null;
}

/** How old a value is, or null when its time is unknown (an unknown time adds no word). */
export function dataAgeLevel(at: string | null | undefined, now: number = Date.now()): DataAgeLevel | null {
  const t = timeOf(at);
  if (t === null) return null;
  const age = now - t;
  if (age >= OLD_AFTER_MS) return 'old';
  return age >= OLDER_AFTER_MS ? 'older' : 'fresh';
}

/** A time relative to `now`: minutes up to an hour, hours up to two days, then days. Null when unknown. */
export type RelativeAge = { readonly unit: 'now' } | { readonly unit: 'minute' | 'hour' | 'day'; readonly value: number } | null;

export function relativeAge(at: string | null | undefined, now: number = Date.now()): RelativeAge {
  const t = timeOf(at);
  if (t === null) return null;
  const min = Math.floor(Math.max(0, now - t) / 60_000);
  if (min < 1) return { unit: 'now' };
  if (min < 60) return { unit: 'minute', value: min };
  const hours = Math.floor(min / 60);
  if (hours < 48) return { unit: 'hour', value: hours };
  return { unit: 'day', value: Math.floor(hours / 24) };
}

const SHORT: Intl.RelativeTimeFormatOptions = { style: 'short', numeric: 'always' };
const formatters = new Map<string, { short: Intl.RelativeTimeFormat; now: Intl.RelativeTimeFormat }>();

/** "vor 3 Std." / "3 hr. ago" in the reader's language; '–' when unknown. */
export function relativeAgeText(rel: RelativeAge, locale: string): string {
  if (!rel) return '–';
  let f = formatters.get(locale);
  if (!f) {
    formatters.set(locale, (f = { short: new Intl.RelativeTimeFormat(locale, SHORT), now: new Intl.RelativeTimeFormat(locale, { style: 'short', numeric: 'auto' }) }));
  }
  return rel.unit === 'now' ? f.now.format(0, 'second') : f.short.format(-rel.value, rel.unit);
}

const LINE = /^(\d{1,2})\.(\d{1,2})$/;

/** The patch of a version as "x.y"; null when there is none. */
export function gameVersionLabel(version: string | null | undefined): string | null {
  const label = patchLabel(version);
  return LINE.test(label) ? label : null;
}

/** A newer patch is live than the one the value was seen in. Unknown on either side claims nothing. */
export function isUnverified(gameVersion: string | null | undefined, liveVersion: string | null | undefined): boolean {
  const a = LINE.exec(gameVersionLabel(gameVersion) ?? '');
  const b = LINE.exec(gameVersionLabel(liveVersion) ?? '');
  if (!a || !b) return false;
  return Number(a[1]) < Number(b[1]) || (Number(a[1]) === Number(b[1]) && Number(a[2]) < Number(b[2]));
}

/** The oldest patch of several versions, as "x.y"; versions nobody recorded are left out, null when none is left. */
export function oldestPatch(versions: readonly (string | null | undefined)[]): string | null {
  let oldest: string | null = null;
  for (const v of versions) {
    const label = gameVersionLabel(v);
    if (label && (oldest === null || isUnverified(label, oldest))) oldest = label;
  }
  return oldest;
}

/**
 * The stand a value made of several may claim: its oldest part. A part without a time wins nothing (an unknown age
 * is no age), so null only when no part has one.
 */
export function oldestStand<T extends Pick<DataStand, 'at'>>(stands: readonly (T | null | undefined)[]): T | null {
  let oldest: T | null = null;
  let oldestAt = Infinity;
  for (const s of stands) {
    const t = s ? timeOf(s.at) : null;
    if (s && t !== null && t < oldestAt) {
      oldest = s;
      oldestAt = t;
    }
  }
  return oldest;
}

// ── Which patch was live at a moment ───────────────────────────────────────

/** One LIVE patch line with the date of its NEWEST release (`patch_stability_patches`). */
export interface PatchDate {
  readonly line: string;
  readonly at: number;
  /** The dated release is the line's first one (x.y.0), so the date is the start of the line. */
  readonly first: boolean;
}

export interface PatchTimeline {
  /** Newest first. */
  readonly patches: readonly PatchDate[];
  /** When the table was read: a later moment may already belong to a patch it does not know. */
  readonly readAt: number;
}

/** A report from shortly after the table was read still belongs to its newest patch: the table is refreshed daily. */
const KNOWN_AHEAD_MS = DAY_MS;

/** Table rows → the timeline; rows without a usable line or date are dropped. */
export function patchTimelineOf(rows: readonly { patch_line?: string | null; live_at?: string | null; notes_slug?: string | null }[], readAt: number): PatchTimeline {
  const patches = rows
    .flatMap((r) => {
      const at = timeOf(r?.live_at);
      if (at === null || !LINE.test(r?.patch_line ?? '')) return [];
      const release = /alpha-\d+-\d+(?:-(\d+))?-live/.exec(r.notes_slug ?? '');
      return [{ line: r.patch_line as string, at, first: !!release && Number(release[1] ?? 0) === 0 }];
    })
    .sort((a, b) => b.at - a.at);
  return { patches, readAt };
}

/**
 * The patch (x.y) that was live at `iso`, or null when the dates do not settle it. The table dates a line by its
 * newest release: 4.10 carries the day of 4.10.3. So a moment before the newest patch belongs to the patch before
 * it only when the newer line is dated by its first release.
 */
export function gameVersionAt(iso: string | null | undefined, timeline: PatchTimeline | null): string | null {
  const t = timeOf(iso);
  if (t === null || !timeline || t > timeline.readAt + KNOWN_AHEAD_MS) return null;
  const i = timeline.patches.findIndex((p) => t >= p.at);
  if (i < 0) return null;
  return i === 0 || timeline.patches[i - 1].first ? timeline.patches[i].line : null;
}
