import type {
  StarEarnedEvent,
  StarUnlockKey,
  VerseComet,
  VerseExplorerPatch,
  VerseExplorerState,
  VersePoint,
  VerseStarKey,
} from '../data/verse.models';
import { currentPatchName, samePatch } from '../data/patch-alias';

/** Stars per patch constellation (server: `verse_explorer_state`). */
export const STARS_PER_PATCH = 7;

/**
 * The order in which the 7 stars of a constellation light up — SYMMETRIC, never
 * along the outline. The hull is a top view with the nose up, so its mirror axis
 * is the vertical line through the centroid. Stars closest to that axis (nose,
 * tail, spine) light first, then mirrored pairs from the inside out: sorting by
 * |x − cx| puts the left and right partner of a pair next to each other; the
 * tie-break (smaller y first, then smaller x) keeps the result deterministic.
 *
 * Returns point indices; the first `starCount` of them are lit.
 */
export function symmetricLightOrder(points: readonly VersePoint[]): number[] {
  if (points.length === 0) return [];
  const cx = points.reduce((a, p) => a + p[0], 0) / points.length;
  const eps = 1e-6;
  return points
    .map((p, i) => ({ i, d: Math.abs(p[0] - cx), y: p[1], x: p[0] }))
    .sort((a, b) => {
      // Points whose axis distance differs by < 2 % of the width count as one ring.
      const ring = Math.round(a.d * 50) - Math.round(b.d * 50);
      if (ring !== 0) return ring;
      if (Math.abs(a.y - b.y) > eps) return a.y - b.y;
      return a.x - b.x;
    })
    .map((e) => e.i);
}

/** The lit point indices for a star count. */
export function litIndices(points: readonly VersePoint[], starCount: number): Set<number> {
  return new Set(symmetricLightOrder(points).slice(0, Math.max(0, Math.min(points.length, starCount))));
}

/**
 * Rank of each point in the lighting order (0 = first). Drives the CSS stagger
 * of the light-up animation so it, too, runs centre → outside.
 */
export function lightRank(points: readonly VersePoint[]): number[] {
  const rank: number[] = new Array<number>(points.length).fill(0);
  symmetricLightOrder(points).forEach((idx, r) => (rank[idx] = r));
  return rank;
}

/**
 * What an emblem/image draws while no constellation of the patch is known: ONE
 * single star in the middle (0..1), never a made-up shape.
 */
export const SINGLE_STAR: readonly VersePoint[] = [[0.5, 0.5]];

/**
 * Task-slot layout of the dome when a patch has no uploaded constellation yet
 * (the 7 tasks need 7 places): a single-seat fighter seen from above, nose up
 * (a Gladius-like delta: nose, wing roots, swept wingtips, twin engines), in
 * 0..1. Stored in OUTLINE order (clockwise from the nose) because every renderer
 * closes the figure in stored order — the old "arrow" was listed row by row and
 * drew as a zig-zag (#414). Never used for emblems or images, see {@link SINGLE_STAR}.
 */
export const FALLBACK_POINTS: readonly VersePoint[] = [
  [0.5, 0.06],
  [0.6, 0.4],
  [0.92, 0.7],
  [0.62, 0.9],
  [0.38, 0.9],
  [0.08, 0.7],
  [0.4, 0.4],
];

/**
 * Generated supernova constellation (streak 7): a 7-ray burst seeded by the
 * patch line, so every supernova differs but stays reproducible.
 */
export function supernovaPoints(seed: string): VersePoint[] {
  const rnd = mulberry32(hashSeed(`supernova:${seed}`));
  const pts: VersePoint[] = [];
  for (let i = 0; i < STARS_PER_PATCH; i++) {
    const a = -Math.PI / 2 + (i / STARS_PER_PATCH) * Math.PI * 2;
    const r = 0.3 + rnd() * 0.18;
    pts.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]);
  }
  return pts;
}

/** FNV-1a 32-bit — the seed hash the Rust mirror uses as well. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32 PRNG → floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where a task is done. `newship` = the patch's newest vehicle detail when known. */
export type StarTarget =
  | { readonly kind: 'patch' }
  | { readonly kind: 'route'; readonly link: string; readonly queryParams?: Record<string, string> }
  | { readonly kind: 'newship'; readonly fallback: string };

export interface StarTask {
  readonly key: VerseStarKey;
  /** `starmap.task.<i18nKey>.{title,how,link}`. */
  readonly i18nKey: string;
  readonly target: StarTarget;
}

const TASKS: Record<VerseStarKey, StarTask> = {
  notes: { key: 'notes', i18nKey: 'notes', target: { kind: 'patch' } },
  archive: { key: 'archive', i18nKey: 'archive', target: { kind: 'route', link: '/codex' } },
  loadout: { key: 'loadout', i18nKey: 'loadout', target: { kind: 'route', link: '/hq/hangar' } },
  comet: { key: 'comet', i18nKey: 'comet', target: { kind: 'patch' } },
  'cx-newship': { key: 'cx-newship', i18nKey: 'cxNewship', target: { kind: 'newship', fallback: '/codex' } },
  'cx-keybinds': { key: 'cx-keybinds', i18nKey: 'cxKeybinds', target: { kind: 'route', link: '/codex/keybinds' } },
  'cx-changed': { key: 'cx-changed', i18nKey: 'cxChanged', target: { kind: 'newship', fallback: '/codex' } },
  'cx-blueprint': { key: 'cx-blueprint', i18nKey: 'cxBlueprint', target: { kind: 'route', link: '/codex/blueprint' } },
  'cx-fps': { key: 'cx-fps', i18nKey: 'cxFps', target: { kind: 'route', link: '/codex/fps' } },
  'cx-loadout': { key: 'cx-loadout', i18nKey: 'cxLoadout', target: { kind: 'newship', fallback: '/codex' } },
  // Done on the star map itself (the guess track) — the link leads back to it.
  'cx-guess': { key: 'cx-guess', i18nKey: 'cxGuess', target: { kind: 'route', link: '/verse/explorer' } },
};

export function starTask(key: VerseStarKey): StarTask {
  return TASKS[key];
}

/** Resolves a task target to a routerLink for a patch. */
export function taskLink(task: StarTask, patchLine: string, newShipClass: string | null): string {
  switch (task.target.kind) {
    case 'patch':
      return `/verse/patches/${patchLine}`;
    case 'route':
      return task.target.link;
    case 'newship':
      return newShipClass ? `/codex/ship/${encodeURIComponent(newShipClass)}` : task.target.fallback;
  }
}

export type StreakRewardKey = 'road' | 'nebula' | 'live' | 'reserve' | 'meteor' | 'supernova';

/**
 * Display thresholds of the streak road. Whether a reward is unlocked always
 * comes from the server (`VerseExplorerState.rewards`), never from these numbers.
 */
export const STREAK_REWARDS: readonly { readonly key: StreakRewardKey; readonly at: number }[] = [
  { key: 'road', at: 2 },
  { key: 'nebula', at: 3 },
  { key: 'live', at: 4 },
  { key: 'reserve', at: 5 },
  { key: 'meteor', at: 6 },
  { key: 'supernova', at: 7 },
];

/** Local calendar date of `d` as `yyyy-mm-dd`. */
function localYmd(d: Date): string {
  const m = d.getMonth() + 1;
  return `${d.getFullYear()}-${String(m).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * sr-meteor plays only on a patch's LIVE day — the Starscape app's rule: the
 * LIVE day is the reader's local calendar day that contains the instant
 * `live_at` (converted to local time first). A 17:00 UTC release is the same
 * day in Europe and the Americas and the next day east of UTC+7, and never a
 * day early anywhere — comparing the UTC date of `live_at` with the local date
 * got that wrong. The shower ends at local midnight.
 */
export function isLiveDay(liveAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!liveAt) return false;
  const at = new Date(liveAt);
  if (Number.isNaN(at.getTime())) return false;
  return localYmd(at) === localYmd(now);
}

/** What a shared Kartograph badge shows — everything travels in the link, no user id. */
export interface KartographBadge {
  readonly rank: number;
  readonly patch: string;
  readonly stars: number;
  readonly sun: boolean;
}

const PATCH_RE = /^\d{1,2}\.\d{1,2}$/;

export function badgeQuery(b: KartographBadge): Record<string, string> {
  return { rank: String(b.rank), patch: b.patch, stars: String(b.stars), sun: b.sun ? '1' : '0' };
}

/** Parses (and clamps) badge query params; null when the link is unusable. */
export function parseBadge(q: { get(name: string): string | null }): KartographBadge | null {
  const patch = q.get('patch') ?? '';
  const rank = Number(q.get('rank'));
  const stars = Number(q.get('stars'));
  if (!PATCH_RE.test(patch) || !Number.isInteger(rank) || rank < 1 || rank > 999) return null;
  return {
    rank,
    patch,
    stars: Number.isInteger(stars) ? Math.max(0, Math.min(STARS_PER_PATCH, stars)) : 0,
    sun: q.get('sun') === '1',
  };
}

/**
 * Community constellation: per lighting rank (centre → outside) the share of
 * explorers who earned the offered key in that slot, 0..1. Offered key i sits
 * on the i-th star of the symmetric order, the same mapping the own map uses.
 */
export function communityLevels(
  offered: readonly VerseStarKey[],
  stars: Readonly<Partial<Record<VerseStarKey, number>>>,
  explorers: number,
): number[] {
  return Array.from({ length: STARS_PER_PATCH }, (_, i) => {
    const key = offered[i];
    if (!key || explorers <= 0) return 0;
    return Math.max(0, Math.min(1, (stars[key] ?? 0) / explorers));
  });
}

// ------------------------------------------------------------ explorer view

/**
 * Static effort rank per task (1 = quickest). Drives the "next suggested task"
 * on the star map and the front-page chip: the quickest OPEN task wins.
 */
export const TASK_EFFORT: Readonly<Record<VerseStarKey, number>> = {
  notes: 1,
  'cx-guess': 2,
  comet: 2,
  archive: 3,
  'cx-keybinds': 4,
  'cx-fps': 4,
  'cx-newship': 5,
  'cx-changed': 6,
  'cx-blueprint': 6,
  loadout: 7,
  'cx-loadout': 8,
};

/** Stars needed per patch milestone (mirrors `unlocks` in `verse_explorer_state`). */
export const PATCH_UNLOCK_AT = { logEntry: 1, community: 3, wallpaper: 7 } as const;

/** One task of a patch as the map draws it. */
export interface StarTaskView {
  readonly key: VerseStarKey;
  readonly i18nKey: string;
  readonly done: boolean;
  /** ISO timestamp the star was earned; null while open. */
  readonly doneAt: string | null;
  /** routerLink target. */
  readonly link: string;
  readonly effort: number;
  /** An open task that cannot be done right now (comet tip after the lock). */
  readonly locked: boolean;
}

/**
 * The tasks of a patch in the server's offered order. `newShipClass` is the
 * revealed hull (null until the guess was made, so no link ever gives it away).
 */
export function buildTaskViews(patch: VerseExplorerPatch): StarTaskView[] {
  const newShip = patch.guess.answerClass ?? patch.constellation?.className ?? null;
  return patch.offered.map((key) => {
    const task = starTask(key);
    const done = patch.stars.includes(key);
    return {
      key,
      i18nKey: task.i18nKey,
      done,
      doneAt: patch.starDates[key] ?? null,
      link: taskLink(task, patch.patchLine, newShip),
      effort: TASK_EFFORT[key],
      locked: !done && ((key === 'comet' && patch.comet.locked) || (key === 'cx-guess' && patch.guess.state !== 'open')),
    };
  });
}

/** The quickest open, doable task — the one the map and the front-page chip suggest. */
export function nextTask(tasks: readonly StarTaskView[]): StarTaskView | null {
  let best: StarTaskView | null = null;
  for (const t of tasks) {
    if (t.done || t.locked) continue;
    if (!best || t.effort < best.effort) best = t;
  }
  return best;
}

/** Everything the redesigned map needs for one patch, derived from the server payload. */
export interface PatchMapView {
  readonly patchLine: string;
  readonly lit: number;
  readonly total: number;
  readonly tasks: readonly StarTaskView[];
  readonly next: StarTaskView | null;
  readonly comet: VerseComet;
  readonly guess: VerseExplorerPatch['guess'];
}

export function patchMapView(patch: VerseExplorerPatch): PatchMapView {
  const tasks = buildTaskViews(patch);
  return {
    patchLine: patch.patchLine,
    lit: patch.starCount,
    total: STARS_PER_PATCH,
    tasks,
    next: nextTask(tasks),
    comet: patch.comet,
    guess: patch.guess,
  };
}

/**
 * Rewards / milestones that flipped from locked to unlocked between two
 * explorer states: the patch milestones of `patchLine` (first star, community
 * at 3, wallpaper at 7), the first Kartograph rank, the streak rewards and the
 * sun collection. `before` null (state not loaded yet) counts everything the
 * patch had as locked, so a first-ever star still reports its log entry.
 */
export function crossedUnlocks(
  before: VerseExplorerState | null,
  after: VerseExplorerState,
  patchLine: string,
): StarUnlockKey[] {
  const out: StarUnlockKey[] = [];
  const pb = before?.patches.find((p) => p.patchLine === patchLine);
  const pa = after.patches.find((p) => p.patchLine === patchLine);
  if (pa) {
    if (pa.unlocks.logEntry && !pb?.unlocks.logEntry) out.push('logEntry');
    if (pa.unlocks.community && !pb?.unlocks.community) out.push('community');
    if (pa.unlocks.wallpaper && !pb?.unlocks.wallpaper) out.push('wallpaper');
  }
  // the rank opens with the first tier (lit stars, not a completed map)
  if (rankProgressOf(after).tier >= 1 && rankProgressOf(before).tier < 1) out.push('kartograph');
  for (const k of ['road', 'nebula', 'live', 'reserve', 'meteor', 'supernova', 'sunCollection'] as const) {
    if (after.rewards[k] && !before?.rewards[k]) out.push(k);
  }
  return out;
}

/** The event for a freshly earned star; null when the patch is not in the new state. */
export function starEarnedEvent(
  key: VerseStarKey,
  patchLine: string,
  before: VerseExplorerState | null,
  after: VerseExplorerState,
): StarEarnedEvent | null {
  const pa = after.patches.find((p) => p.patchLine === patchLine);
  if (!pa) return null;
  return {
    key,
    patchLine,
    lit: pa.starCount,
    total: STARS_PER_PATCH,
    unlocked: crossedUnlocks(before, after, patchLine),
  };
}

// ------------------------------------------------------------ dome (redesigned map)

/** How a star of the dome reads: dormant core, the suggested next one, or lit. */
export type StarSlotState = 'open' | 'next' | 'done';

/** One star of the dome: a point of the constellation bound to one task. */
export interface StarSlot {
  /** Point index in the constellation. */
  readonly index: number;
  /** Position in 0..100 of the figure box. */
  readonly x: number;
  readonly y: number;
  /** Order in this dome: done (oldest first), the suggested one, then open (0 = first). */
  readonly rank: number;
  readonly state: StarSlotState;
  /** The task this star stands for; null on a point without an offered task. */
  readonly task: StarTaskView | null;
}

/**
 * Where the next star should light: the not-done star next to an end of the
 * LONGEST contiguous chain of done stars along the closed outline (point order
 * i → i+1, last → first), so the figure grows as one line instead of in
 * scattered bits. Equal chains and both ends of a chain tie-break by the lower
 * point index. Nothing done → the first point of the symmetric lighting order
 * (the nose, the same anchor every other surface lights first). All done → -1.
 */
export function guidedStarIndex(done: readonly boolean[], anchor = 0): number {
  const n = done.length;
  const count = done.filter(Boolean).length;
  if (count === 0) return n ? anchor : -1;
  if (count === n) return -1;
  let bestLen = 0;
  let best = -1;
  for (let i = 0; i < n; i++) {
    // A run starts at a done star whose predecessor is not done.
    if (!done[i] || done[(i - 1 + n) % n]) continue;
    let len = 0;
    while (done[(i + len) % n]) len++;
    const ends = [(i - 1 + n) % n, (i + len) % n];
    const cand = Math.min(...ends);
    if (len > bestLen || (len === bestLen && cand < best)) {
      bestLen = len;
      best = cand;
    }
  }
  return best;
}

/**
 * Binds tasks to stars. Done tasks (oldest first) are replayed through
 * {@link guidedStarIndex}, so each lands where the guide pointed at that moment
 * and an already-lit star never moves when a new one is added. The suggested
 * next task takes the guided position of the current state; the remaining open
 * tasks fill the other points in symmetric lighting order. `rank` is the order
 * in this dome (done, then next, then open) and drives the entry stagger.
 */
export function starSlots(
  points: readonly VersePoint[] | null | undefined,
  tasks: readonly StarTaskView[],
  next: StarTaskView | null,
): StarSlot[] {
  const pts = points && points.length === STARS_PER_PATCH ? points : FALLBACK_POINTS;
  const n = pts.length;
  const sym = symmetricLightOrder(pts);
  const done = tasks.filter((t) => t.done).sort((a, b) => (a.doneAt ?? '').localeCompare(b.doneAt ?? ''));
  const open = tasks.filter((t) => !t.done && t !== next);
  const mask: boolean[] = new Array<boolean>(n).fill(false);
  const taskAt: (StarTaskView | null)[] = new Array<StarTaskView | null>(n).fill(null);
  const rankAt: number[] = new Array<number>(n).fill(-1);
  let r = 0;
  const place = (task: StarTaskView): void => {
    const at = guidedStarIndex(mask, sym[0]);
    if (at < 0) return;
    taskAt[at] = task;
    rankAt[at] = r++;
    if (task.done) mask[at] = true;
  };
  for (const t of done) place(t);
  if (next && !next.done) place(next);
  const free = sym.filter((i) => rankAt[i] < 0);
  let k = 0;
  for (const t of open) {
    const i = free[k++];
    if (i === undefined) break;
    taskAt[i] = t;
    rankAt[i] = r++;
  }
  for (const i of free) if (rankAt[i] < 0) rankAt[i] = r++;
  return pts.map((p, i) => {
    const task = taskAt[i];
    const state: StarSlotState = !task ? 'open' : task.done ? 'done' : task === next ? 'next' : 'open';
    return { index: i, x: p[0] * 100, y: p[1] * 100, rank: rankAt[i], state, task };
  });
}

/** One outline edge of the constellation (closed polygon in point order). */
export interface StarEdge {
  readonly from: StarSlot;
  readonly to: StarSlot;
  /** Both ends done: a solid line; otherwise it is drawn dashed (the figure is not complete there). */
  readonly lit: boolean;
  /** Order among the lit edges (drives the draw stagger); -1 when not lit. */
  readonly drawOrder: number;
}

export function constellationEdges(slots: readonly StarSlot[]): StarEdge[] {
  let order = 0;
  return slots.map((from, i) => {
    const to = slots[(i + 1) % slots.length];
    const lit = from.state === 'done' && to.state === 'done';
    return { from, to, lit, drawOrder: lit ? order++ : -1 };
  });
}

/** faded = no tip / missed · tipped = waiting for LIVE · hit = the sun rose. */
export type SunState = 'faded' | 'tipped' | 'hit';

/** The sun next to a constellation: its own sun first, else the comet that is still in the air. */
export function sunState(sun: boolean, comet: VerseComet | null): SunState {
  if (sun || comet?.state === 'hit') return 'hit';
  return comet?.state === 'tipped' ? 'tipped' : 'faded';
}

/** True once the patch's LIVE date is reached (a future `live_at` is a scheduled, not a live patch). */
export function isPatchLive(p: Pick<VerseExplorerPatch, 'liveAt'>, now: number = Date.now()): boolean {
  if (!p.liveAt) return false;
  const t = Date.parse(p.liveAt);
  return Number.isFinite(t) && t <= now;
}

/**
 * The patch the map opens on: the newest patch that is LIVE. A line without a
 * LIVE date is never it - neither the announced next line nor an older name of
 * it (a tip stored under 4.11 before CIG renamed it to 5.0 joins the payload as
 * a map of its own, #454). Without any LIVE patch: the newest line that is not
 * the announced one, else the newest map.
 */
export function defaultPatch(state: VerseExplorerState, now: number = Date.now()): VerseExplorerPatch | null {
  const up = state.upcoming?.patchLine;
  return (
    state.patches.find((p) => isPatchLive(p, now)) ??
    state.patches.find((p) => up === undefined || !samePatch(p.patchLine, up)) ??
    state.patches[0] ??
    null
  );
}

/**
 * The maps the patch switcher offers, newest first, one per patch: lines that
 * are the same patch under an old and a new name (4.11 / 5.0, `PATCH_ALIASES`)
 * collapse into one entry, so the switcher never lists "5.0" twice (#454).
 * The kept map of such a pair: the LIVE one, else the announced line the
 * server tracks (`upcoming`), else the one stored under the current name.
 */
export function patchChoices(state: VerseExplorerState, now: number = Date.now()): VerseExplorerPatch[] {
  const up = state.upcoming?.patchLine;
  const rank = (p: VerseExplorerPatch): number =>
    isPatchLive(p, now) ? 0 : p.patchLine === up ? 1 : p.patchLine === currentPatchName(p.patchLine) ? 2 : 3;
  const best = new Map<string, VerseExplorerPatch>();
  for (const p of state.patches) {
    const key = currentPatchName(p.patchLine);
    const kept = best.get(key);
    if (!kept || rank(p) < rank(kept)) best.set(key, p);
  }
  return state.patches.filter((p) => best.get(currentPatchName(p.patchLine)) === p);
}

/**
 * Another map whose constellation can still be guessed, for a reader whose
 * selected map has no open guess (already guessed, or no ship to recognise):
 * the newest such entry of the switcher (#455). The map opens on the LIVE
 * patch, so the announced patch's open guess would otherwise only be found by
 * opening the switcher. Null when the selected map's own guess is open.
 */
export function openGuessElsewhere(
  state: VerseExplorerState,
  selected: VerseExplorerPatch,
  now: number = Date.now(),
): VerseExplorerPatch | null {
  if (selected.guess.state === 'open') return null;
  return patchChoices(state, now).find((p) => p !== selected && p.guess.state === 'open') ?? null;
}

/** `YYYY-MM-DD` plus `days` (UTC calendar arithmetic, no time zone drift). */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Today in the reader's calendar as `YYYY-MM-DD`. */
export function todayYmd(now: Date = new Date()): string {
  return localYmd(now);
}

/** One day token of the comet rail; `win` = within ±1 day of the tip. */
export interface CometDay {
  readonly ymd: string;
  readonly win: boolean;
  readonly on: boolean;
}

export function cometDays(start: string, count: number, tipped: string | null): CometDay[] {
  const tipDay = tipped ? Date.parse(`${tipped}T00:00:00Z`) : NaN;
  return Array.from({ length: count }, (_, i) => {
    const ymd = addDays(start, i);
    const diff = Math.abs(Date.parse(`${ymd}T00:00:00Z`) - tipDay) / 86_400_000;
    return { ymd, win: !Number.isNaN(diff) && diff <= 1, on: ymd === tipped };
  });
}

/**
 * Where a comet window opens: a tip sits in the middle, an open rail starts
 * tomorrow (the server refuses a date in the past, today may be past LIVE time).
 */
export function cometWindowStart(tipped: string | null, today: string, count = 12): string {
  if (tipped) return addDays(tipped, -Math.floor(count / 2) + 1);
  return addDays(today, 1);
}

/**
 * The dome rim under a token rail: token `i` of `n` sinks by `i² · k` px
 * (`reverse` = the rim rises to the right). Path in a 100 × height box.
 */
export function railCurve(n: number, k: number, reverse: boolean): { d: string; height: number } {
  const steps = 24;
  const sink = (i: number) => (reverse ? n - 1 - i : i) ** 2 * k;
  const pts: string[] = [];
  for (let s = 0; s <= steps; s++) {
    const i = (s / steps) * (n - 1);
    pts.push(`${s === 0 ? 'M' : 'L'}${((s / steps) * 100).toFixed(2)} ${(sink(i) + 1).toFixed(2)}`);
  }
  return { d: pts.join(''), height: Math.ceil((n - 1) ** 2 * k + 2) };
}

/** One stop of the series road. */
export interface SeriesStop {
  readonly key: StreakRewardKey;
  readonly at: number;
  readonly on: boolean;
  /** The first locked stop — the next reward. */
  readonly next: boolean;
}

/* ------------------------------------------------------------------ */
/* Rank tiers (the rank page, note #3 of 2026-11-13).                  */
/* ------------------------------------------------------------------ */

/**
 * Lit stars (all patch lines together) needed for each of the 7 rank tiers.
 * The server's `kartograph.stars` counts every lit star of every constellation;
 * the client folds it into 7 tiers (1, 3, 7, 12, 18, 26, 35): the first tiers
 * come within a patch or two so a new reader feels the climb, tier 5 sits at
 * about three patches, the top tiers take years of patches, so tier 7 stays rare.
 */
export const RANK_TIER_AT = [1, 3, 7, 12, 18, 26, 35] as const;
export const RANK_TIER_COUNT = RANK_TIER_AT.length;
/** i18n keys of the tiers (`starmap.rankPage.tier.<key>.name|meaning`), tier 1 first. */
export const RANK_TIER_KEYS = ['observer', 'surveyor', 'navigator', 'cartographer', 'astrographer', 'master', 'keeper'] as const;
export type RankTierKey = (typeof RANK_TIER_KEYS)[number];

/** Tier 0..7 for a number of lit stars; 0 = not ranked yet. */
export function rankTier(stars: number): number {
  const n = Number.isFinite(stars) ? Math.floor(stars) : 0;
  let tier = 0;
  for (const at of RANK_TIER_AT) if (n >= at) tier++;
  return tier;
}

/**
 * The reader's lit stars across all patch lines: the server's `kartograph.stars`
 * when present, otherwise the sum of every patch's lit stars (older server).
 */
export function rankStars(state: Pick<VerseExplorerState, 'kartograph' | 'patches'> | null | undefined): number {
  if (!state) return 0;
  const server = state.kartograph.stars;
  if (typeof server === 'number' && Number.isFinite(server)) return Math.max(0, Math.floor(server));
  let sum = 0;
  for (const p of state.patches) sum += Math.min(STARS_PER_PATCH, Math.max(0, p.starCount));
  return sum;
}

/** The current tier, the next one and how far the reader is on the way there. */
export interface RankProgress {
  /** Lit stars across all patch lines. */
  readonly stars: number;
  readonly tier: number;
  readonly key: RankTierKey | null;
  /** null on tier 7. */
  readonly next: { readonly tier: number; readonly key: RankTierKey; readonly at: number } | null;
  /** Stars still missing for the next tier (0 on tier 7). */
  readonly toNext: number;
  /** 0..1 share of the way from the current tier's threshold to the next one. */
  readonly share: number;
}

export function rankProgress(starCount: number): RankProgress {
  const stars = Number.isFinite(starCount) ? Math.max(0, Math.floor(starCount)) : 0;
  const tier = rankTier(stars);
  const key = tier > 0 ? RANK_TIER_KEYS[tier - 1] : null;
  if (tier >= RANK_TIER_COUNT) return { stars, tier, key, next: null, toNext: 0, share: 1 };
  const at = RANK_TIER_AT[tier];
  const from = tier > 0 ? RANK_TIER_AT[tier - 1] : 0;
  return {
    stars,
    tier,
    key,
    next: { tier: tier + 1, key: RANK_TIER_KEYS[tier], at },
    toNext: at - stars,
    share: Math.min(1, Math.max(0, (stars - from) / (at - from))),
  };
}

/** Progress straight from the explorer state (null state = unranked). */
export function rankProgressOf(state: Pick<VerseExplorerState, 'kartograph' | 'patches'> | null | undefined): RankProgress {
  return rankProgress(rankStars(state));
}

/** Sun splinters that make one small sun (concept 2026-11-14: an x.y.z hit earns one splinter). */
export const SPLINTERS_PER_SUN = 3;

/** Splinters folded into small suns plus the remainder ("Splitter n von 3"); never touches stars or rank. */
export function foldSplinters(count: number | null | undefined): { readonly suns: number; readonly rest: number } {
  const n = typeof count === 'number' && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return { suns: Math.floor(n / SPLINTERS_PER_SUN), rest: n % SPLINTERS_PER_SUN };
}

/** How a tier reads on the ladder. */
export type TierState = 'earned' | 'current' | 'locked';

export function tierState(tier: number, current: number): TierState {
  return tier < current ? 'earned' : tier === current ? 'current' : 'locked';
}

/**
 * Rank rewards: purely cosmetic, unlocked on the client from the tier alone
 * (the tier itself comes from the server's rank, nothing else is stored).
 * Tiers 3 and 4 change what the wallpaper draws (older patch lines as faint
 * companions, an amber tint); from tier 5 on they change the crest too.
 */
export type TierRewardKey = 'wallpaper' | 'badge' | 'companions' | 'tint' | 'frame' | 'deepfield' | 'orbit';
export const TIER_REWARDS: readonly { readonly key: TierRewardKey; readonly tier: number }[] = [
  { key: 'wallpaper', tier: 1 },
  { key: 'badge', tier: 2 },
  { key: 'companions', tier: 3 },
  { key: 'tint', tier: 4 },
  { key: 'frame', tier: 5 },
  { key: 'deepfield', tier: 6 },
  { key: 'orbit', tier: 7 },
];

export function hasTierReward(tier: number, key: TierRewardKey): boolean {
  return TIER_REWARDS.some((r) => r.key === key && tier >= r.tier);
}

/** Wallpaper formats, all open from tier 1 (concept 2026-11-14); tiers 3/4 change what is drawn instead. */
export const WALLPAPER_PHONE = { width: 1179, height: 2556 } as const;
export const WALLPAPER_ULTRAWIDE = { width: 5120, height: 1440 } as const;

/** localStorage: the rank items the reader has already seen on the rank page. */
export const RANK_SEEN_KEY = 'sc.starmap.rankSeen';

/**
 * Everything that counts as "new on the rank page": every reached tier, every
 * unlocked rank reward and every reached series stop (the server's rewards).
 */
export function rankNewsItems(state: Pick<VerseExplorerState, 'kartograph' | 'patches' | 'rewards'>): string[] {
  const tier = rankProgressOf(state).tier;
  const out: string[] = [];
  for (let t = 1; t <= tier; t++) out.push(`tier:${t}`);
  for (const r of TIER_REWARDS) if (tier >= r.tier) out.push(`reward:${r.key}`);
  for (const s of STREAK_REWARDS) if (state.rewards[s.key]) out.push(`series:${s.key}`);
  return out;
}

/** Items already seen; an unreadable store counts as nothing seen. */
export function readRankSeen(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(RANK_SEEN_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeRankSeen(items: readonly string[]): void {
  try {
    localStorage.setItem(RANK_SEEN_KEY, JSON.stringify(items));
  } catch {
    /* private mode / quota: the marker may show again, nothing breaks */
  }
}

/** True when the rank page holds something the reader has not opened yet. */
export function hasRankNews(items: readonly string[], seen: ReadonlySet<string>): boolean {
  return items.some((i) => !seen.has(i));
}

/** Stops of the series road; unlocked state from the server, never from the numbers. */
export function seriesStops(rewards: VerseExplorerState['rewards']): SeriesStop[] {
  let marked = false;
  return STREAK_REWARDS.map((r) => {
    const on = rewards[r.key];
    const next = !on && !marked;
    if (next) marked = true;
    return { key: r.key, at: r.at, on, next };
  });
}
