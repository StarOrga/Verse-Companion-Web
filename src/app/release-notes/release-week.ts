import { Release, ReleaseNoteItem } from './release-notes.service';

/**
 * "Diese Woche" — the biggest topics of the current ISO calendar week, derived
 * from that week's changelog entries alone (no extra data source):
 *
 * - an entry's topic is its build-time `area` (news, codex, uploader, …) or its
 *   label-like changelog prefix (`topic`); entries with neither count as "general";
 * - a topic scores by what changed: Added 3, Changed / Removed / Security 2,
 *   everything else 1 — so a week with one new feature beats three small fixes;
 * - ties break on the number of entries, then on the most recent entry;
 *   "general" always ranks after named topics.
 *
 * A week without entries yields null and the page renders no notice at all.
 */

export const WEEK_TOP = 3;

const WEIGHT: Readonly<Record<string, number>> = { added: 3, changed: 2, removed: 2, security: 2 };

export interface WeekTopic {
  /** `area:<id>`, `topic:<lowercased prefix>` or `general`. */
  key: string;
  /** Build-time area id (`releaseNotes.area.<id>`), null for a prefix topic. */
  area: string | null;
  /** Changelog prefix as written ("Search"), when the entry had no known area. */
  topic: string | null;
  score: number;
  entries: number;
  /** The heaviest, newest entry of the topic: the line the notice quotes. */
  lead: ReleaseNoteItem;
  /** First in-app link among the topic's entries (lead first), null when none. */
  link: string | null;
}

export interface WeekSummary {
  year: number;
  week: number;
  /** Monday and Sunday of the week, local `YYYY-MM-DD`. */
  start: string;
  end: string;
  entries: number;
  releases: number;
  topics: WeekTopic[];
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** ISO-8601 week of a local date: Monday start, week 1 holds the year's first Thursday. */
export function isoWeek(day: Date): { year: number; week: number; monday: Date } {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const thursday = new Date(monday);
  thursday.setDate(monday.getDate() + 3);
  const year = thursday.getFullYear();
  const jan1 = new Date(year, 0, 1);
  const week = 1 + Math.floor(Math.round((thursday.getTime() - jan1.getTime()) / 86_400_000) / 7);
  return { year, week, monday };
}

function weight(category: string): number {
  const first = category.trim().split(/[\s/]+/)[0]?.toLowerCase() ?? '';
  return WEIGHT[first] ?? 1;
}

function keyOf(it: ReleaseNoteItem): string {
  if (it.area) return `area:${it.area}`;
  if (it.topic) return `topic:${it.topic.toLowerCase()}`;
  return 'general';
}

/** The current week's top topics, or null when the week has no entries. Releases arrive newest first. */
export function weekSummary(releases: readonly Release[], today: Date = new Date(), limit = WEEK_TOP): WeekSummary | null {
  const { year, week, monday } = isoWeek(today);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const start = ymd(monday);
  const end = ymd(sunday);

  const topics = new Map<string, WeekTopic & { order: number; leadWeight: number }>();
  let entries = 0;
  let releaseCount = 0;
  let order = 0;
  for (const r of releases) {
    const date = r.date.slice(0, 10);
    if (date < start || date > end) continue;
    releaseCount++;
    for (const s of r.sections) {
      const w = weight(s.category);
      for (const it of s.items) {
        entries++;
        order++;
        const key = keyOf(it);
        const t = topics.get(key);
        if (!t) {
          topics.set(key, {
            key,
            area: it.area ?? null,
            topic: it.area ? null : (it.topic ?? null),
            score: w,
            entries: 1,
            lead: it,
            link: it.link ?? null,
            order,
            leadWeight: w,
          });
          continue;
        }
        t.score += w;
        t.entries++;
        // Newest first: an older entry only takes the lead when it weighs more.
        if (w > t.leadWeight) {
          t.lead = it;
          t.leadWeight = w;
          if (it.link) t.link = it.link;
        }
        t.link ??= it.link ?? null;
      }
    }
  }
  if (!entries) return null;

  const ranked = [...topics.values()].sort(
    (a, b) =>
      Number(a.key === 'general') - Number(b.key === 'general') ||
      b.score - a.score ||
      b.entries - a.entries ||
      a.order - b.order,
  );
  return {
    year,
    week,
    start,
    end,
    entries,
    releases: releaseCount,
    topics: ranked.slice(0, limit).map(({ key, area, topic, score, entries: n, lead, link }) => ({
      key,
      area,
      topic,
      score,
      entries: n,
      lead,
      link,
    })),
  };
}

/** A lead line cut at a word boundary near `max` characters. */
export function excerpt(item: ReleaseNoteItem, max = 140): string {
  const s = (item.title ? `${item.title} ${item.text}` : item.text).trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, '')} …`;
}
