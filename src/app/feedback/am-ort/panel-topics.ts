import type { FeedbackMessage, FeedbackRow } from '../../admin/feedback/feedback.types';
import { displayTitle, feedbackBucket, isArchived, plainText, reviewSince, timeOf, topicNumber } from '../../admin/feedback/feedback.types';
import { TurnItem, splitRoute } from '../../admin/feedback/am-ort/admin-turn.logic';
import { splitViewMarker } from '../feedback-area.types';
import type { FeedbackSpot } from '../feedback-context';
import { AuthorFeedbackRow, rowUserStatus } from '../user-feedback.types';
import { DockPin, DockPinState, isOpenPinState, routePath, sameRoutePath, titleOf } from './dock-pins';

/**
 * Pure model of the feedback panel ("Kartei", concept 20261215-2258): every topic this person can
 * see, sorted onto the four steps of the title line. An admin sees the whole board, everybody else
 * their own topics; both arrive here as the same {@link PanelTopic}, so the card stack, the lists,
 * the page tiles and the pins draw from one list.
 */

/** The steps of the title line, in the order a topic walks them. */
export const PANEL_STATIONS = ['received', 'in_progress', 'turn', 'live'] as const;
export type PanelStation = (typeof PANEL_STATIONS)[number];

export interface PanelTopic {
  /** The `admin_feedback` id. */
  id: string;
  number: number | null;
  title: string;
  /** What the card says under the title: the change, or the author's own words. Empty when the title says it all. */
  text: string;
  /** `text` is the author's own words (drawn as a quote), not the routine's. */
  quote: boolean;
  route: string | null;
  spot: FeedbackSpot | null;
  /** The moment the step began, for "vor 2 Stunden". */
  at: string;
  station: PanelStation;
  state: DockPinState;
  /** The picture of the spot: the review shot, else the author's page screenshot. */
  image: string | null;
  /** Before picture of a review; null = nothing to compare. */
  before: string | null;
  /** Admin: the step that waits on them. */
  item?: TurnItem;
  /** Admin: the board row. */
  row?: FeedbackRow;
  /** The person's own topic (the side that answers questions and withdraws). */
  own?: AuthorFeedbackRow;
}

const IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

/** The body picture that shows the page: the automatic page screenshot, else the first picture. */
export function pagePicture(body: string | null | undefined): string | null {
  const all = [...(body ?? '').matchAll(IMAGE_RE)];
  return (all.find((m) => m[1].startsWith('screenshot-')) ?? all[0])?.[2] ?? null;
}

/** The author's words without markup; empty when they only repeat the title. */
function wordsOf(body: string, title: string): string {
  const text = plainText(splitViewMarker(body).body);
  return text === title ? '' : text;
}

const TURN_STATE: Record<TurnItem['kind'], DockPinState> = { release: 'approval', question: 'waiting', review: 'review' };

const TITLE_MAX = 120;

function boardTopic(row: FeedbackRow, replies: readonly FeedbackMessage[] | undefined, item: TurnItem | undefined): PanelTopic {
  const title = displayTitle(row, TITLE_MAX);
  const words = wordsOf(row.body, title);
  const base = {
    id: row.id,
    number: topicNumber(row),
    title,
    text: words,
    quote: !!words,
    route: row.route ?? null,
    spot: row.spot ?? null,
    image: row.review_after_url ?? pagePicture(row.body),
    before: row.review_before_url && row.review_after_url ? row.review_before_url : null,
    row,
  };
  if (item) {
    const changed = item.kind === 'review' ? item.changed : undefined;
    return {
      ...base,
      ...(changed ? { text: changed, quote: false } : {}),
      item,
      station: 'turn',
      state: TURN_STATE[item.kind],
      at: item.kind === 'review' ? reviewSince(row) : row.created_at,
    };
  }
  if (isArchived(row, replies)) {
    const declined = row.status === 'declined' || row.status === 'rejected';
    const note = declined ? plainText(row.decision_note ?? '') : '';
    return {
      ...base,
      ...(note ? { text: note, quote: false } : {}),
      station: 'live',
      state: declined ? 'declined' : 'live',
      at: row.live_at ?? row.shipped_at ?? row.processed_at ?? row.updated_at,
    };
  }
  const fresh = feedbackBucket(row, replies) === 'todo';
  return { ...base, station: fresh ? 'received' : 'in_progress', state: fresh ? 'received' : 'in_progress', at: fresh ? row.created_at : row.updated_at };
}

const newestFirst = (a: PanelTopic, b: PanelTopic): number => timeOf(b.at) - timeOf(a.at);

/** The admin's view: the whole board. The waiting topics keep the order of `items` (release, question, review). */
export function boardTopics(
  rows: readonly FeedbackRow[],
  threads: ReadonlyMap<string, readonly FeedbackMessage[]>,
  items: readonly TurnItem[],
): PanelTopic[] {
  const seen = new Set<string>();
  const turn: PanelTopic[] = [];
  for (const item of items) {
    if (seen.has(item.row.id)) continue;
    seen.add(item.row.id);
    turn.push(boardTopic(item.row, threads.get(item.row.id), item));
  }
  const rest = rows.filter((r) => !seen.has(r.id)).map((r) => boardTopic(r, threads.get(r.id), undefined));
  return [...turn, ...rest.sort(newestFirst)];
}

/** Everybody else's view: the topics they filed themselves. */
export function ownTopics(rows: readonly AuthorFeedbackRow[]): PanelTopic[] {
  const all = rows.map((row): PanelTopic => {
    const state = rowUserStatus(row);
    const title = titleOf(row.body);
    const station: PanelStation = state === 'waiting' ? 'turn' : state === 'declined' ? 'live' : state;
    const words = wordsOf(row.body, title);
    return {
      id: row.id,
      number: null,
      title,
      text: state === 'declined' && row.decision_note ? row.decision_note : words,
      quote: !(state === 'declined' && row.decision_note) && !!words,
      route: row.route ?? null,
      spot: row.spot ?? null,
      at: station === 'received' ? row.created_at : row.updated_at,
      station,
      state,
      image: pagePicture(row.body),
      before: null,
      own: row,
    };
  });
  return all.sort((a, b) => (a.station === 'turn' && b.station === 'turn' ? timeOf(a.at) - timeOf(b.at) : newestFirst(a, b)));
}

/**
 * The board plus the admin's own questions: a topic this admin filed through the user channel and
 * was asked about is theirs to answer, so its own side wins over the board's.
 */
export function withOwnQuestions(board: readonly PanelTopic[], own: readonly PanelTopic[]): PanelTopic[] {
  const asked = own.filter((t) => t.state === 'waiting');
  if (!asked.length) return [...board];
  const ids = new Set(asked.map((t) => t.id));
  const numbers = new Map(board.map((t) => [t.id, t.number]));
  return [...asked.map((t) => ({ ...t, number: numbers.get(t.id) ?? null })), ...board.filter((t) => !ids.has(t.id))];
}

export function stationTopics(topics: readonly PanelTopic[], station: PanelStation): PanelTopic[] {
  return topics.filter((t) => t.station === station);
}

/** A number for a tab: past 99 the exact count says nothing more. */
export function stationCount(n: number): string {
  return n > 99 ? '99+' : String(n);
}

/** The pins of the open topics; a topic without a page hangs nowhere. */
export function panelPins(topics: readonly PanelTopic[]): DockPin[] {
  return topics
    .filter((t) => isOpenPinState(t.state) && !!t.route)
    .map((t) => ({
      id: `topic:${t.id}`,
      state: t.state,
      station: t.station,
      route: t.route,
      spot: t.spot,
      title: t.title,
      updatedAt: t.at,
      topicId: t.id,
    }));
}

/** Where the stack stands: the topic in front and the ones behind it, wrapping round. */
export function stackOf(
  turn: readonly PanelTopic[],
  current: { id: string | null; index: number },
  behind: number,
): { front: PanelTopic | null; index: number; behind: PanelTopic[] } {
  if (!turn.length) return { front: null, index: 0, behind: [] };
  const found = current.id ? turn.findIndex((t) => t.id === current.id) : -1;
  // A settled topic leaves the list: its place now holds the next one.
  const index = found >= 0 ? found : current.index < turn.length ? Math.max(0, current.index) : 0;
  const next = Array.from({ length: Math.min(behind, turn.length - 1) }, (_, i) => turn[(index + 1 + i) % turn.length]);
  return { front: turn[index], index, behind: next };
}

// ---- Pages --------------------------------------------------------------------------------

/**
 * A stored route as a link target. `splitRoute` refuses the admin surface (a stored route must not
 * lead an admin into it); the board page itself is a fixed address and stays reachable, without
 * whatever query the topic carried.
 */
export function topicLink(route: string | null | undefined): { path: string; query: Record<string, string> } | null {
  return splitRoute(route) ?? (routePath(route) === BOARD_PATH ? { path: BOARD_PATH, query: {} } : null);
}

export const BOARD_PATH = '/admin/feedback';

export interface PageName {
  /** i18n key of the page; null when `detail` names it. */
  key: string | null;
  /** The thing on a detail page ("Freelancer Max"), or the bare path when the page has no name. */
  detail: string | null;
}

/** Page names by path prefix, most specific first. */
const PAGE_KEYS: readonly (readonly [string, string])[] = [
  ['/verse/news', 'fusionBar.place.news'],
  ['/verse/patches', 'fusionBar.place.patches'],
  ['/verse/gallery', 'fusionBar.place.gallery'],
  ['/verse/explorer', 'verse.area.starmap'],
  ['/verse', 'nav.verse'],
  ['/codex/refinery', 'fusionBar.place.refinery'],
  ['/codex/commodities', 'fusionBar.place.commodities'],
  ['/codex/trade-routes', 'fusionBar.place.tradeRoutes'],
  ['/codex/upcoming', 'fusionBar.place.upcoming'],
  ['/codex/keybinds', 'fusionBar.place.keybinds'],
  ['/codex/fps', 'fusionBar.kinds.fps'],
  ['/codex', 'nav.codex'],
  ['/hq/hangar', 'hq.tabs.hangar'],
  ['/hq/locker', 'hq.tabs.locker'],
  ['/hq/ops', 'hq.tabs.ops'],
  ['/hq/spots', 'hq.tabs.spots'],
  ['/hq', 'nav.hq'],
  ['/apps/extension', 'fusionBar.place.extension'],
  ['/apps', 'fusionBar.place.download'],
  ['/settings', 'fusionBar.place.settings'],
  ['/social', 'fusionBar.place.social'],
  ['/release-notes', 'fusionBar.place.releaseNotes'],
  [BOARD_PATH, 'adminFeedback.title'],
  ['/admin', 'nav.adminMenu'],
];
const CODEX_KINDS: readonly string[] = ['ship', 'weapon', 'component', 'item', 'ammunition', 'manufacturer', 'blueprint', 'armor'];

/** What a page is called in the panel; a detail page carries its thing's name. */
export function pageName(route: string | null | undefined): PageName {
  const path = routePath(route);
  const seg = path.split('/').filter(Boolean);
  if (seg[0] === 'codex' && seg.length === 2 && seg[1] === 'index') {
    const kind = new URLSearchParams((route ?? '').split('#')[0].split('?')[1] ?? '').get('kind') ?? '';
    return { key: CODEX_KINDS.includes(kind) ? `codex.kinds.${kind}` : 'nav.codex', detail: null };
  }
  if (seg[0] === 'codex' && seg.length === 3 && CODEX_KINDS.includes(seg[1])) return { key: null, detail: spell(seg[2], seg[1] === 'ship') };
  const hit = PAGE_KEYS.find(([p]) => path === p || path.startsWith(`${p}/`));
  return hit ? { key: hit[1], detail: null } : { key: null, detail: path || null };
}

/** A class name as words: "misc_freelancer_max" reads "Freelancer Max" (a ship drops its maker's code). */
function spell(slug: string, ship: boolean): string {
  let text = slug;
  try {
    text = decodeURIComponent(slug);
  } catch {
    // Swallowed on purpose: a broken escape in a stored route is client data; its raw text still names the page.
  }
  const words = text.split(/[_\-\s]+/).filter(Boolean);
  if (ship && words.length > 1) words.shift();
  return words.map((w) => (w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

export interface PageTile {
  /** The path all its topics share; '' = topics without a page. */
  path: string;
  /** The route its name comes from (path and query). */
  route: string | null;
  link: { path: string; query: Record<string, string> } | null;
  topics: PanelTopic[];
  here: boolean;
  image: string | null;
}

/**
 * The open topics by page: the page on screen first, then the pages that wait on this person, then
 * the fullest; topics without a page close the overview. `station` narrows the tiles to the topics
 * of one step (Live included); null = every open topic.
 */
export function pageTiles(topics: readonly PanelTopic[], route: string, station: PanelStation | null = null): PageTile[] {
  const groups = new Map<string, PanelTopic[]>();
  for (const t of topics) {
    if (station ? t.station !== station : t.station === 'live') continue;
    const path = routePath(t.route);
    groups.set(path, [...(groups.get(path) ?? []), t]);
  }
  // A finished topic still shows what its page looks like.
  const pictures = new Map<string, string>();
  for (const t of [...topics].sort(newestFirst)) {
    const path = routePath(t.route);
    if (t.image && path && !pictures.has(path)) pictures.set(path, t.image);
  }
  const tiles = [...groups].map(([path, list]): PageTile => {
    const newest = [...list].sort(newestFirst);
    const first = newest.find((t) => t.route) ?? newest[0];
    const link = topicLink(first.route);
    return {
      path,
      route: first.route,
      // The page, not one topic's filters: several topics share the tile.
      link: link && { path: link.path, query: list.length === 1 ? link.query : {} },
      topics: list,
      here: !!path && sameRoutePath(path, route),
      image: newest.find((t) => t.image)?.image ?? pictures.get(path) ?? null,
    };
  });
  const rank = (t: PageTile): number => (!t.path ? 3 : t.here ? 0 : t.topics.some((x) => x.station === 'turn') ? 1 : 2);
  return tiles.sort((a, b) => rank(a) - rank(b) || b.topics.length - a.topics.length || a.path.localeCompare(b.path));
}

// ---- The picture cut to the spot --------------------------------------------------------------

interface Size {
  w: number;
  h: number;
}

export interface PictureFit {
  /** Where the whole picture lies behind its frame, in px. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** The spot inside the frame; null when the picture does not show it or shows nothing else. */
  mark: { x: number; y: number; w: number; h: number } | null;
}

/** A spot that takes more of the page than this has no place to point at. */
const WHOLE_PAGE_SHARE = 0.6;
/** How far the picture's shape may be off the viewport's and still be a shot of that viewport. */
const SHAPE_TOLERANCE = 0.03;

/**
 * Lay a picture into a frame so the reported spot is in the middle, as close up as `zoom` allows,
 * and never past the picture's edge. Only a shot of the author's whole view can be cut that way:
 * the picture's shape tells (a cropped or foreign picture just fills the frame from its top).
 */
export function fitPicture(image: Size, frame: Size, spot: FeedbackSpot | null, zoom: number): PictureFit | null {
  if (!(image.w > 0 && image.h > 0 && frame.w > 0 && frame.h > 0)) return null;
  const cover = Math.max(frame.w / image.w, frame.h / image.h);
  const at = spotShare(image, spot);
  if (!at) {
    const width = image.w * cover;
    return { left: (frame.w - width) / 2, top: 0, width, height: image.h * cover, mark: null };
  }
  const close = 0.8 * Math.min(frame.w / (at.w * image.w), frame.h / (at.h * image.h));
  const scale = Math.min(Math.max(close, cover), cover * zoom);
  const width = image.w * scale;
  const height = image.h * scale;
  const pull = (centre: number, size: number, room: number) => Math.min(0, Math.max(room - size, room / 2 - centre * size));
  const left = pull(at.x + at.w / 2, width, frame.w);
  const top = pull(at.y + at.h / 2, height, frame.h);
  return { left, top, width, height, mark: { x: left + at.x * width, y: top + at.y * height, w: at.w * width, h: at.h * height } };
}

/** The visible part of the spot as a share of the picture, or null when there is nothing to cut to. */
function spotShare(image: Size, spot: FeedbackSpot | null): { x: number; y: number; w: number; h: number } | null {
  const vp = spot?.viewport;
  const r = spot?.rect;
  if (!vp || !r || !(vp.w > 0 && vp.h > 0)) return null;
  if (Math.abs(image.w / image.h / (vp.w / vp.h) - 1) > SHAPE_TOLERANCE) return null;
  const x = Math.max(0, r.x);
  const y = Math.max(0, r.y);
  const w = Math.min(vp.w, r.x + r.w) - x;
  const h = Math.min(vp.h, r.y + r.h) - y;
  if (w <= 0 || h <= 0 || (w * h) / (vp.w * vp.h) > WHOLE_PAGE_SHARE) return null;
  return { x: x / vp.w, y: y / vp.h, w: w / vp.w, h: h / vp.h };
}
