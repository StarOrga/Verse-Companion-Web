import { Release } from './release-notes.service';

/**
 * The release tally above the "What's New" timeline (#524), derived from the
 * release notes alone, so it moves with every release:
 *
 * - **total**: every release the notes know of, across the apps of this repo.
 *   A plain `x.y.z` heading is a web release; a prefixed heading
 *   (`desktop-0.4.5`, the Data Uploader's predecessor) belongs to its app; an
 *   entry that names an app version ("Data Uploader 0.88.1: …",
 *   "Browser extension 0.1.5", "Ships wallpaper-app 0.4.2") counts that version
 *   once. Apps release without a changelog line now and then, so this is the
 *   floor the notes prove, never more.
 * - **cadence** (web releases only, their version numbers are complete): a
 *   release that raises the major is a major, one that raises the minor a
 *   minor, anything else a patch; the average interval is the span from the
 *   first to the newest web release divided by how many of that kind came.
 *   The first release starts the line and counts as none of them. No major
 *   yet (alpha, `0.x`) stays null and the page says so.
 * - **record**: the day with the most releases (newest day wins a tie).
 */

export type StatsApp = 'web' | 'uploader' | 'starscape' | 'extension';

/** Display order of the per-app breakdown. */
export const STATS_APPS: readonly StatsApp[] = ['web', 'uploader', 'starscape', 'extension'];

export interface Cadence {
  /** Releases of this kind (version bumps), never 0 — no release of a kind is null. */
  count: number;
  /** Average days between two of them. */
  days: number;
}

export interface ReleaseStats {
  total: number;
  /** Apps with at least one release, in {@link STATS_APPS} order. */
  apps: { app: StatsApp; count: number }[];
  /** Major of the newest web release (0 during the alpha). */
  currentMajor: number;
  major: Cadence | null;
  minor: Cadence | null;
  patch: Cadence | null;
  /** Date of the first web release, `YYYY-MM-DD`: the cadence averages from here. */
  since: string;
  /** Busiest release day, local `YYYY-MM-DD`. */
  record: { date: string; count: number } | null;
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;
const PREFIXED = /^([a-z][a-z-]*?)-v?(\d+\.\d+\.\d+)$/i;
const DATE = /^\d{4}-\d{2}-\d{2}/;

/** Heading prefixes and the app they belong to. */
const PREFIX_APP: Readonly<Record<string, StatsApp>> = {
  desktop: 'uploader',
  'desktop-tool': 'uploader',
  'data-uploader': 'uploader',
  uploader: 'uploader',
  'wallpaper-app': 'starscape',
  starscape: 'starscape',
  extension: 'extension',
  'browser-extension': 'extension',
};

/** "<App name> [v]x.y.z" inside an entry. The name must stand right before the number. */
const APP_MENTION =
  /\b(data[\s-]uploader|desktop[\s-]tool|starscape|wallpaper[\s-]app|browser[\s-]extension)\s+v?(\d+\.\d+\.\d+)\b(?!\.\d|-)/gi;

function mentionApp(name: string): StatsApp {
  const n = name.toLowerCase();
  if (n.startsWith('starscape') || n.startsWith('wallpaper')) return 'starscape';
  if (n.startsWith('browser')) return 'extension';
  return 'uploader';
}

type Triple = [number, number, number];

function compare(a: Triple, b: Triple): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function dayIndex(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** The tally, or null when the notes hold no dated web release. */
export function releaseStats(releases: readonly Release[]): ReleaseStats | null {
  const versions: Record<StatsApp, Set<string>> = {
    web: new Set(),
    uploader: new Set(),
    starscape: new Set(),
    extension: new Set(),
  };
  const web: { v: Triple; day: number; date: string }[] = [];
  const perDay = new Map<string, number>();

  for (const r of releases) {
    const version = r.version.trim();
    const date = DATE.test(r.date) ? r.date.slice(0, 10) : null;
    const plain = version.match(SEMVER);
    if (plain) {
      const v: Triple = [Number(plain[1]), Number(plain[2]), Number(plain[3])];
      const key = v.join('.');
      if (!versions.web.has(key)) {
        versions.web.add(key);
        if (date) web.push({ v, day: dayIndex(date), date });
      }
    } else {
      const prefixed = version.match(PREFIXED);
      const app = prefixed ? PREFIX_APP[prefixed[1].toLowerCase()] : undefined;
      if (prefixed && app) versions[app].add(prefixed[2]);
    }
    if (date) perDay.set(date, (perDay.get(date) ?? 0) + 1);

    for (const s of r.sections) {
      for (const it of s.items) {
        for (const m of `${it.title} ${it.text}`.matchAll(APP_MENTION)) versions[mentionApp(m[1])].add(m[2]);
      }
    }
  }
  if (!web.length) return null;

  web.sort((a, b) => a.day - b.day || compare(a.v, b.v));
  let majors = 0;
  let minors = 0;
  let patches = 0;
  for (let i = 1; i < web.length; i++) {
    const [prev, cur] = [web[i - 1].v, web[i].v];
    if (cur[0] !== prev[0]) majors++;
    else if (cur[1] !== prev[1]) minors++;
    else patches++;
  }
  const span = web[web.length - 1].day - web[0].day;
  const cadence = (count: number): Cadence | null => (count ? { count, days: span / count } : null);

  let record: ReleaseStats['record'] = null;
  for (const [date, count] of perDay) {
    if (!record || count > record.count || (count === record.count && date > record.date)) record = { date, count };
  }

  const apps = STATS_APPS.map((app) => ({ app, count: versions[app].size })).filter((a) => a.count > 0);
  return {
    total: apps.reduce((n, a) => n + a.count, 0),
    apps,
    currentMajor: web[web.length - 1].v[0],
    since: web[0].date,
    major: cadence(majors),
    minor: cadence(minors),
    patch: cadence(patches),
    record,
  };
}

export interface Interval {
  /** `hour` / `day`: exactly one ("every hour", "daily"); `hours` / `days`: {@link value} of them. */
  unit: 'hour' | 'hours' | 'day' | 'days';
  value: number;
  /** Fraction digits to show (one below ten days, none above). */
  digits: 0 | 1;
}

/** An average interval in the unit a reader takes in at a glance: hours under a day, days from there. */
export function interval(days: number): Interval {
  if (days < 1) {
    const hours = Math.max(1, Math.round(days * 24));
    return hours === 1 ? { unit: 'hour', value: 1, digits: 0 } : { unit: 'hours', value: hours, digits: 0 };
  }
  const digits = days < 10 ? 1 : 0;
  const value = digits ? Math.round(days * 10) / 10 : Math.round(days);
  return value === 1 ? { unit: 'day', value: 1, digits: 0 } : { unit: 'days', value, digits };
}
