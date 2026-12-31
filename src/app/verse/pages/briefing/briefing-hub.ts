import { isVotableChannel } from '../../../news/channel-build-votes.service';
import { compareVersionsDesc, patchLineOf, versionSegments, type PatchLineGroup } from '../../../news/patch-notes';
import { releaseLabel } from '../../../core/patch-label';
import { currentPatchName } from '../../data/patch-alias';
import { channelStability } from '../../../news/patch-stability';
import type { ChannelBuildSample, StabilityVerdict } from '../../../news/patch-stability';
import { chipFromVerdict, type StabilityChipData } from '../../../news/stability-chip.component';
import type { VerseChannelBuild, VerseChannelInfo, VerseDigestItem } from '../../data/verse.models';
import type { VerseNewsItem } from '../../../news/news.service';
import { runningRewardEnd } from '../../../news/news-rewards';
import { daysUntil, eventPhase, type EventTeaser, type VerseEvent } from '../../../news/news-events';

/** News rows in the hub's accordion: one open, the rest as slim rows. */
export const HUB_NEWS = 4;
/** Events and running reward posts among the hub's news rows (feedback #466, #535): at most this many, so the news never vanish from the hub. */
export const HUB_EVENTS = 2;

/** One row of the hub's news accordion: a news post or an in-game event sorted in among them (feedback #466). */
export type HubEntry =
  /** `until`: the last day of a reward that can be collected right now (feedback #535), else null. */
  | { readonly kind: 'news'; readonly id: string; readonly at: number; readonly news: VerseNewsItem; readonly until: string | null }
  | { readonly kind: 'event'; readonly id: string; readonly at: number; readonly event: VerseEvent; readonly phase: 'running' | 'upcoming' };

/**
 * The date an event sorts by among the news (feedback #466). An event has no
 * publish date, only its run, so it ranks by how current it is:
 * - running: its start day, but never older than yesterday — it is happening
 *   now, so it stays among the freshest rows however long ago it began (a
 *   month-long festival must not drop under last week's posts);
 * - upcoming: today minus the days until it starts — an event three days away
 *   ranks like a three-day-old post, one two months away like a two-month-old
 *   one, so a far-off date does not jump above every fresh post.
 */
export function eventSortAt(e: Pick<VerseEvent, 'start' | 'end'>, now: number): number {
  if (eventPhase(e, now) === 'running') {
    const start = Date.parse(`${e.start}T00:00:00Z`);
    return Math.max(Number.isFinite(start) ? start : 0, now - DAY_MS);
  }
  return now - Math.max(0, daysUntil(e.start, now)) * DAY_MS;
}

/** The numeric comm-link id of an RSI permalink, so an event and the feed's post about it are recognised as one page. */
export function commLinkId(url: string): string | null {
  return /\/comm-link\/[^/]+\/(\d+)/.exec(url)?.[1] ?? null;
}

/**
 * News and in-game events as one list, newest first (feedback #466): the
 * events' timeline teaser (running first, then upcoming) joins the news by
 * {@link eventSortAt}; at most {@link HUB_EVENTS} events and `max` rows.
 *
 * What can be collected or played right now never drops out (feedback #535):
 * a reward post still in its run ({@link runningRewardEnd}, looked up in the
 * whole feed `pool`, not only in the newest `news`) ranks like a running event
 * and shares its slots, and on a day with many fresh posts these rows take the
 * last places instead of vanishing. An event and the post it links to are one row.
 */
export function hubEntries(
  news: readonly VerseNewsItem[],
  teaser: EventTeaser,
  now: number,
  max = HUB_NEWS,
  pool: readonly VerseNewsItem[] = news,
): HubEntry[] {
  const newestFirst = (a: HubEntry, b: HubEntry): number => b.at - a.at;
  const event = (e: VerseEvent, phase: 'running' | 'upcoming'): HubEntry =>
    ({ kind: 'event', id: `e:${e.id}`, at: eventSortAt(e, now), event: e, phase });
  const post = (n: VerseNewsItem, until: string | null): HubEntry => {
    const at = Date.parse(n.publishedAt) || 0;
    return { kind: 'news', id: `n:${n.id}`, at: until ? Math.max(at, now - DAY_MS) : at, news: n, until };
  };

  const eventPages = new Set(teaser.running.map((e) => commLinkId(e.url)).filter((id) => id !== null));
  const isEventPage = (n: VerseNewsItem): boolean => eventPages.has(commLinkId(n.url ?? '') ?? '');
  const running = [
    ...teaser.running.map((e) => event(e, 'running')),
    ...pool.filter((n) => !isEventPage(n)).flatMap((n) => {
      const until = runningRewardEnd(n, now);
      return until ? [post(n, until)] : [];
    }),
  ].sort(newestFirst).slice(0, HUB_EVENTS);

  const taken = new Set(running.map((r) => r.id));
  const rest = [
    ...news.filter((n) => !isEventPage(n) && !taken.has(`n:${n.id}`)).map((n) => post(n, null)),
    ...teaser.upcoming.slice(0, HUB_EVENTS - running.length).map((e) => event(e, 'upcoming')),
  ].sort(newestFirst);
  return [...running, ...rest.slice(0, Math.max(0, max - running.length))].sort(newestFirst);
}

/** Gallery candidates: the newest as the feature, six more as the mosaic below it, the rest are spares for pictures that fail to load. */
export const HUB_GALLERY = 14;
/** The fixed channel slots under the LIVE feature, top to bottom. */
export const HUB_CHANNELS = ['hotfix', 'ptu', 'evocati'] as const;
export type HubChannelKind = 'live' | (typeof HUB_CHANNELS)[number];

export interface HubChannel {
  readonly kind: HubChannelKind;
  /** Null: nothing running in this channel right now (the quiet slot). */
  readonly version: string | null;
  readonly line: string | null;
  /** The stability chip's data; null for a quiet slot and for Evocati (no chip, it would never change). */
  readonly chip: StabilityChipData | null;
  /** Whole days since the version entered the channel; null when unknown ("–"). */
  readonly sinceDays: number | null;
  /** PTU / Evocati wave of the newest notes; null when they name none. */
  readonly wave: number | null;
}

/** `4.3.1` → `4.3`. */
export function lineOf(version: string): string {
  const m = /^(\d+)\.(\d+)/.exec(version.trim());
  return m ? `${m[1]}.${m[2]}` : version.trim();
}

function segs(line: string): number[] {
  return line.split('.').map((s) => Number.parseInt(s, 10) || 0);
}

function cmp(a: string, b: string): number {
  const x = segs(a);
  const y = segs(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** The newest known line below `line`; without one, the minor counted down (4.4 → 4.3). */
export function previousLine(line: string, known: readonly string[]): string | null {
  const below = known.filter((l) => cmp(l, line) < 0).sort((a, b) => cmp(b, a));
  if (below[0]) return below[0];
  const [maj, min] = segs(line);
  return min ? `${maj}.${min - 1}` : null;
}

const CHANNEL_SUFFIX: Readonly<Record<HubChannelKind, string>> = { live: '', hotfix: ' Hotfix', ptu: ' PTU', evocati: ' Evocati' };
const DAY_MS = 86_400_000;

type ChannelInfoMap = Readonly<Record<string, VerseChannelInfo>> | null | undefined;

function sample(b: VerseChannelBuild, toIso: string, fromIso = b.threadFirstAt): ChannelBuildSample {
  return { replies: b.replies, ticketShare: b.ticketShare, ticketVoteShare: b.ticketVoteShare, fromIso, toIso };
}

const EMPTY = { chip: null, sinceDays: null, wave: null } as const;

/**
 * Chip of a test-channel build against the previous build of the SAME channel; PTU is provisional by nature.
 * With the running `version` the chip also applies that build's community votes (#885) — the hub only shows
 * the result, voting happens on the dossier.
 */
function channelChip(kind: HubChannelKind, line: string, cur: ReturnType<typeof channelStability>, prev: ReturnType<typeof channelStability>, prevLabel: string | null, version: string | null = null): StabilityChipData {
  const build = version && isVotableChannel(kind) ? { channel: kind, version } : null;
  return { line, percent: cur?.stability ?? null, early: kind === 'ptu', finished: false, previous: prev?.stability ?? null, previousLabel: prev ? prevLabel : null, build };
}

/** Whole days between an ISO instant and now; null for a missing / unparsable one. */
export function daysSince(iso: string | null | undefined, now: number): number | null {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY_MS)) : null;
}

/**
 * One channel from the digest's `patch.channels` (live / hotfix / ptu /
 * evocati) and `patch.channelInfo`. LIVE is measured by the stability sampler;
 * Hotfix / PTU / Evocati carry the raw numbers of their running build in
 * `channelInfo` (Spectrum threads) and compare with the PREVIOUS BUILD OF THE
 * SAME CHANNEL. Without `channelInfo` for a channel (older digest) the row keeps
 * the grid with "–": a hotfix against the LIVE build, PTU / Evocati against the
 * previous line's PTU / Evocati.
 */
export function hubChannel(
  kind: HubChannelKind,
  channels: Readonly<Record<string, string>> | null | undefined,
  known: readonly string[],
  verdictFor: (line: string) => StabilityVerdict | null,
  channelInfo?: ChannelInfoMap,
  now: number = Date.now(),
): HubChannel {
  const info = kind === 'live' ? undefined : channelInfo?.[kind];
  const version = info?.version?.trim() || channels?.[kind]?.trim() || null;
  if (!version) return { kind, version: null, line: null, ...EMPTY };
  const line = lineOf(version);
  if (kind === 'live') {
    const prev = previousLine(line, known);
    const pv = prev ? verdictFor(prev) : null;
    const p = pv && !pv.insufficient ? pv.stability : null;
    return { kind, version, line, chip: chipFromVerdict(verdictFor(line), { previous: p, previousLabel: p === null ? null : prev }), sinceDays: null, wave: null };
  }
  // Evocati never changes within a build: no chip at all.
  const noChip = kind === 'evocati';
  if (info) {
    const toIso = new Date(now).toISOString();
    const p = info.previous;
    const chip = noChip ? null : channelChip(
      kind,
      line,
      channelStability(sample(info, toIso)),
      p ? channelStability(sample(p, p.endedAt ?? toIso)) : null,
      p ? p.version + CHANNEL_SUFFIX[kind] : null,
      version,
    );
    return { kind, version, line, chip, sinceDays: daysSince(info.startedAt, now), wave: kind === 'hotfix' ? null : info.wave };
  }
  return { kind, version, line, chip: noChip ? null : channelChip(kind, line, null, null, null), sinceDays: null, wave: null };
}

/** The three fixed slots under the LIVE feature — always three rows, quiet when a channel is not running. */
export function hubChannels(
  channels: Readonly<Record<string, string>> | null | undefined,
  known: readonly string[],
  verdictFor: (line: string) => StabilityVerdict | null,
  channelInfo?: ChannelInfoMap,
  now: number = Date.now(),
): HubChannel[] {
  return HUB_CHANNELS.map((k) => hubChannel(k, channels, known, verdictFor, channelInfo, now));
}

/** "Alpha 5.0" / "Patch 4.10.1" in a news title: only an anchored version names a patch (a launcher's "2.19.3" does not). */
const NAMED_PATCH = /\b(?:alpha|patch)\s+v?(\d{1,2}(?:\.\d{1,2}){1,2})(?![\d.])/i;

/** The patch line a news title names ("5.0" for "Alpha 5.0 will be moving to LIVE …"), '' when none. */
export function namedPatchLine(title: string): string {
  const v = NAMED_PATCH.exec(title)?.[1];
  return v ? currentPatchName(patchLineOf(v)) : '';
}

/** The picture a feed item leads with (the server puts the page's og:image first). */
function itemImage(item: Pick<VerseNewsItem, 'thumbnail' | 'images'>): string | null {
  return item.thumbnail ?? item.images?.[0] ?? null;
}

/**
 * The Patches feature image as a fallback chain, best first (feedback #501), so a
 * picture that fails to load hands over to the next one:
 * 1. the LIVE line's own notes — its Patch-Notes comm-link carries the patch's key
 *    art (og:image first, then the channel thumbnail; fetch-verse-news);
 * 2. a news post that names the line ("Alpha 5.0 will be moving to LIVE …",
 *    "Behind the Ships … in Alpha 5.0"): a LIVE post first, an article before a
 *    video, newest first;
 * 3. the earlier lines' art — a hotfix line usually carries none of its own.
 * `liveLine` is the line the hub shows as LIVE; without it the newest line that
 * reached LIVE in the notes stands in.
 */
export function patchImages(
  groups: readonly PatchLineGroup[],
  news: readonly VerseNewsItem[] = [],
  liveLine: string | null = null,
): string[] {
  const wanted = liveLine ? currentPatchName(liveLine) : null;
  const at = groups.findIndex((g) => (wanted ? g.line === wanted : g.isCurrentLive));
  const live = at >= 0 ? groups[at] : null;
  const line = wanted ?? live?.line ?? '';
  const out: string[] = [];
  const add = (url: string | null): void => {
    if (url && !out.includes(url)) out.push(url);
  };
  for (const e of live?.entries ?? []) add(itemImage(e.item));
  if (line) {
    const rank = (n: VerseNewsItem): number => (/\blive\b/i.test(n.title) ? 0 : 2) + (n.channel === 'youtube' ? 1 : 0);
    news
      .filter((n) => n.channel !== 'patch' && !!itemImage(n) && namedPatchLine(n.title) === line)
      .sort((a, b) => rank(a) - rank(b) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
      .forEach((n) => add(itemImage(n)));
  }
  // The previous behaviour stays the last resort: the lines below the LIVE one, newest first
  // (never a newer test line's art, also when the notes do not know the LIVE line yet).
  const below = live
    ? groups.slice(at + 1)
    : wanted
      ? groups.filter((g) => g.line && compareVersionsDesc(g.segments, versionSegments(wanted)) > 0)
      : groups;
  for (const g of below) {
    for (const e of g.entries) add(itemImage(e.item));
  }
  return out;
}

/** The first link of `patchImages` — the picture the hub shows while every candidate loads. */
export function patchImage(groups: readonly PatchLineGroup[], news: readonly VerseNewsItem[] = [], liveLine: string | null = null): string | null {
  return patchImages(groups, news, liveLine)[0] ?? null;
}

/** Gallery previews: digest gallery items that carry an image, rank order (newest feature first). */
export function hubGallery(items: readonly VerseDigestItem[], max = HUB_GALLERY): VerseDigestItem[] {
  const seen = new Set<string>();
  return [...items]
    .sort((a, b) => a.rank - b.rank)
    .filter((i) => i.kind === 'gallery' && !!i.image && !seen.has(i.key) && (seen.add(i.key), true))
    .slice(0, max);
}

/**
 * The mosaic always shows 1 feature + 6 tiles (HUB_GALLERY candidates incl. spares):
 * the digest's gallery items lead, the newest pictures of the gallery source fill up
 * what is missing; a picture already in (same key or same image) never repeats.
 */
export function fillGallery(
  digest: readonly VerseDigestItem[],
  source: readonly VerseDigestItem[],
  max = HUB_GALLERY,
): VerseDigestItem[] {
  const out = hubGallery(digest, max);
  const keys = new Set(out.map((i) => i.key));
  const images = new Set(out.map((i) => i.image));
  for (const s of source) {
    if (out.length >= max) break;
    if (!s.image || keys.has(s.key) || images.has(s.image)) continue;
    keys.add(s.key);
    images.add(s.image);
    out.push(s);
  }
  return out;
}

/** The full LIVE version where the digest knows it ("4.3.1"), else the line. */
export function kickerVersion(channels: Readonly<Record<string, string>> | null | undefined, line: string | null): string | null {
  const v = channels?.['live'] || line;
  return v ? releaseLabel(v) : null;
}

/** The holo has one fixed size: its title takes at most this many characters (two lines at every width). */
export const HOLO_TITLE_MAX = 64;
/** The holo's body: at most this many characters (two lines on desktop, three on phones). */
export const HOLO_BODY_MAX = 110;

/** Shortens the holo's title to its two lines at a word boundary. */
export function holoTitle(text: string | null | undefined): string {
  return holoBody(text, HOLO_TITLE_MAX);
}

/** Shortens the holo's body to two calm lines at a word boundary. */
export function holoBody(text: string | null | undefined, max = HOLO_BODY_MAX): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/, '')} …`;
}
