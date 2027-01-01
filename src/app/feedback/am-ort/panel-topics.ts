import type { FeedbackMessage, FeedbackRow } from '../../admin/feedback/feedback.types';
import { awaitsTriage, displayTitle, feedbackBucket, isArchived, isUserSubmitted, plainText, timeOf, topicNumber } from '../../admin/feedback/feedback.types';
import { TurnItem, shipPage, splitRoute, turnSince } from '../../admin/feedback/am-ort/admin-turn.logic';
import { hqPageOfUrl } from '../../hq/hq-routes';
import { splitViewMarker } from '../feedback-area.types';
import type { FeedbackSpot } from '../feedback-context';
import { AuthorFeedbackRow, rowUserStatus } from '../user-feedback.types';
import { DockPin, DockPinState, isOpenPinState, routePath, sameRoutePath, titleOf } from './dock-pins';
import { TopicFiler, topicFiler } from './turn-groups';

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
  /** The page the topic is about: the routine's correction (`target`, #561), else the one the author stood on. */
  route: string | null;
  /** The topic is about the feedback panel itself (#561): it hangs no pin, has a tile of its own, and its link opens the panel. */
  panel?: boolean;
  /** Without a stored `route`: the page its latest ship changed (#549), only to lead there; it hangs no pin and fills no tile. */
  shipRoute?: string | null;
  /** The modes the page was in (`admin_feedback.view`, #552); board topics only. */
  view?: string | null;
  spot: FeedbackSpot | null;
  /** The moment the step began, for "vor 2 Stunden". */
  at: string;
  station: PanelStation;
  state: DockPinState;
  /** The picture of the topic: the review shot, else the picture the author sent (`topicPicture`). */
  image: string | null;
  /** The picture that shows the page itself: the review shot or the automatic screenshot. Any other `image` is the author's own cut. */
  pageImage: string | null;
  /** Before picture of a review; null = nothing to compare. */
  before: string | null;
  /** Admin: the step that waits on them. */
  item?: TurnItem;
  /** Admin: the board row. */
  row?: FeedbackRow;
  /** Board topics: the group of its author (#539); null for an automatic one. */
  filer?: TopicFiler | null;
  /** The person's own topic (the side that answers questions and withdraws). */
  own?: AuthorFeedbackRow;
}

const IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

/**
 * The pictures of a body. `page` is the automatic page screenshot; `image` is the one that shows what
 * the topic is about: that screenshot when there is a spot to cut it to, else the first picture the
 * author added themselves (#530: on "Ganze Seite" only their own cut says where to look). `elsewhere`:
 * the topic is about another place than the screenshot shows (#561), so only an added picture counts.
 */
export function topicPicture(body: string | null | undefined, spot: FeedbackSpot | null | undefined, elsewhere = false): { image: string | null; page: string | null } {
  const all = [...(body ?? '').matchAll(IMAGE_RE)];
  const isPage = (m: RegExpMatchArray) => m[1].startsWith('screenshot-');
  const page = elsewhere ? null : (all.find(isPage)?.[2] ?? null);
  const added = all.find((m) => !isPage(m))?.[2] ?? null;
  return { image: spotArea(spot) ? (page ?? added) : (added ?? page), page };
}

/** The picture is the author's own cut, not a shot of the page: it is shown whole, never cropped again. */
export function isOwnCut(topic: Pick<PanelTopic, 'image' | 'pageImage'>): boolean {
  return !!topic.image && topic.image !== topic.pageImage;
}

/** The author's words without markup; empty when they only repeat the title. */
function wordsOf(body: string, title: string): string {
  const text = plainText(splitViewMarker(body).body);
  return text === title ? '' : text;
}

const TURN_STATE: Record<TurnItem['kind'], DockPinState> = { release: 'approval', question: 'waiting', answer: 'waiting', review: 'review' };

const TITLE_MAX = 120;

/**
 * The place a board topic is about: the routine's `target` as a whole (#561), else where the author stood. A target
 * carries no measured box, so its spot is found by the selector alone.
 */
function placeOfRow(row: FeedbackRow): Pick<PanelTopic, 'route' | 'view' | 'spot' | 'panel'> {
  const to = row.target;
  if (!to?.route) return { route: row.route ?? null, view: row.view ?? null, spot: row.spot ?? null };
  if (to.panel) return { route: to.route, view: null, spot: null, panel: true };
  const spot = to.selector ? { selector: to.selector, label: '', rect: { x: 0, y: 0, w: 0, h: 0 }, viewport: { w: 0, h: 0 } } : null;
  return { route: to.route, view: to.view ?? null, spot };
}

/** The place of a board row with the page its latest ship changed as the fallback (#549): what „Hingehen“ leads to. */
export function boardPlace(row: FeedbackRow, replies: readonly FeedbackMessage[] | undefined): Pick<PanelTopic, 'id' | 'route' | 'shipRoute' | 'view' | 'spot' | 'panel'> {
  const place = placeOfRow(row);
  return { id: row.id, ...place, shipRoute: place.route ? null : shipPage(replies) };
}

function boardTopic(row: FeedbackRow, replies: readonly FeedbackMessage[] | undefined, item: TurnItem | undefined): PanelTopic {
  const title = displayTitle(row, TITLE_MAX);
  const words = wordsOf(row.body, title);
  const place = boardPlace(row, replies);
  const sent = topicPicture(row.body, place.spot, !!row.target);
  // A review shot shows a page; none of them shows the panel.
  const [before, after] = place.panel ? [null, null] : [row.review_before_url, row.review_after_url];
  const base = {
    number: topicNumber(row),
    title,
    text: words,
    quote: !!words,
    ...place,
    image: after ?? sent.image,
    pageImage: after ?? sent.page,
    before: before && after ? before : null,
    row,
    filer: topicFiler(row),
  };
  if (item) {
    const changed = item.kind === 'review' ? item.changed : undefined;
    return {
      ...base,
      ...(changed ? { text: changed, quote: false } : {}),
      item,
      station: 'turn',
      state: TURN_STATE[item.kind],
      at: turnSince(item),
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

/**
 * A non-admin's topic that needs no release (#570): a collaborator's never does (the database releases it on insert),
 * a viewer's has had it. The routine starts on it by itself; until then an admin may still turn it down.
 */
export function startsUnasked(topic: Pick<PanelTopic, 'row' | 'item' | 'station'>): boolean {
  const { row, item, station } = topic;
  return !!row && !item && station === 'received' && isUserSubmitted(row) && !awaitsTriage(row);
}

const newestFirst = (a: PanelTopic, b: PanelTopic): number => timeOf(b.at) - timeOf(a.at);

/** The admin's view: the whole board. The waiting topics keep the order of `items` (release, question, answer, review). */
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
    const sent = topicPicture(row.body, row.spot);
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
      image: sent.image,
      pageImage: sent.page,
      before: null,
      own: row,
    };
  });
  return all.sort((a, b) => (a.station === 'turn' && b.station === 'turn' ? timeOf(a.at) - timeOf(b.at) : newestFirst(a, b)));
}

/**
 * The board plus the admin's own questions: a topic this admin filed through the user channel and
 * was asked about is theirs to answer, so its own side wins over the board's. Only the board knows the
 * place the routine corrected (#561), so that comes along.
 */
export function withOwnQuestions(board: readonly PanelTopic[], own: readonly PanelTopic[]): PanelTopic[] {
  const asked = own.filter((t) => t.state === 'waiting');
  if (!asked.length) return [...board];
  const ids = new Set(asked.map((t) => t.id));
  const known = new Map(board.map((t) => [t.id, t]));
  const side = (t: PanelTopic): PanelTopic => {
    const b = known.get(t.id);
    const place = b?.row?.target ? { route: b.route, view: b.view, spot: b.spot, panel: b.panel, image: b.image, pageImage: b.pageImage } : {};
    return { ...t, ...place, number: b?.number ?? null, filer: b?.filer };
  };
  return [...asked.map(side), ...board.filter((t) => !ids.has(t.id))];
}

export function stationTopics(topics: readonly PanelTopic[], station: PanelStation): PanelTopic[] {
  return topics.filter((t) => t.station === station);
}

/** A number for a tab: past 99 the exact count says nothing more. */
export function stationCount(n: number): string {
  return n > 99 ? '99+' : String(n);
}

/** The pins of the open topics; a topic without a page, or about the panel itself, hangs nowhere. */
export function panelPins(topics: readonly PanelTopic[]): DockPin[] {
  return topics
    .filter((t) => isOpenPinState(t.state) && !!t.route && !t.panel)
    .map(pinOf);
}

export function pinOf(t: PanelTopic): DockPin {
  return { id: `topic:${t.id}`, state: t.state, station: t.station, route: t.route, spot: t.spot, title: t.title, updatedAt: t.at, topicId: t.id };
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

/** The page a topic's link leads to: the one it is about, else the one its latest ship changed. */
export function placeOf(topic: Pick<PanelTopic, 'route' | 'shipRoute'>): string | null {
  return topic.route || topic.shipRoute || null;
}

export interface TopicLink {
  path: string;
  query: Record<string, string>;
}

/** Query params of the admin pages a topic's link keeps: which tab is open, nothing that names a record or a code. */
const ADMIN_QUERY = ['tab', 'lang', 'product'];

/**
 * A stored route as a link target. `splitRoute` refuses the admin surface (a stored route must not
 * lead an admin wherever its author likes); the pages of the admin hub are fixed addresses and stay
 * reachable, with their tab only (#554). `view`: the modes the page was in (#552). Where the page takes
 * its mode from the address, the link opens it in the one the topic is about.
 */
export function topicLink(route: string | null | undefined, view: string | null = null): TopicLink | null {
  const link = splitRoute(route);
  if (link) return withMode(link, view);
  const path = routePath(route);
  if (path === BOARD_PATH) return { path, query: {} };
  if (!PAGE_KEYS.some((e) => e.parent === ADMIN && e.path === path)) return null;
  const params = queryOf(route);
  return { path, query: Object.fromEntries(ADMIN_QUERY.map((k) => [k, params.get(k) ?? '']).filter(([, v]) => /^[\w-]{1,32}$/.test(v))) };
}

/**
 * Where the link of a topic's place leads: its page in the mode it was filed in. On that page (`here`) already, the
 * mode stays as it is (the pages read it only when they open).
 */
export function placeLink(topic: Pick<PanelTopic, 'route' | 'shipRoute' | 'view'>, here: string): TopicLink | null {
  const place = placeOf(topic);
  return topicLink(place, sameRoutePath(place, here) ? null : topic.view);
}

/** The five HQ pages, a Codex ship page and an item page read `?view=` once when they open. */
function withMode(link: TopicLink, view: string | null): TopicLink {
  if (!view || link.query['view']) return link;
  const modes = new Map(view.split(' · ').map((m) => (m.includes('=') ? [m.slice(0, m.indexOf('=')), m.slice(m.indexOf('=') + 1)] : ['ship', m]) as [string, string]));
  const [area, kind, thing] = link.path.split('/').filter(Boolean);
  const mode = area === 'hq' ? (hqPageOfUrl(link.path) && kind !== 'mining' ? modes.get('hq') : null)
    : area === 'codex' && thing ? modes.get(kind === 'ship' ? 'ship' : 'item') : null;
  return mode && ['chart', 'holo', 'classic'].includes(mode) ? { ...link, query: { ...link.query, view: mode } } : link;
}

function queryOf(route: string | null | undefined): URLSearchParams {
  return new URLSearchParams((route ?? '').split('#')[0].split('?')[1] ?? '');
}

export const BOARD_PATH = '/admin/feedback';

/** `?feedback=<topic id>`: the panel opens on that topic's card (#561), so a topic about the panel has an address, in a new tab too. */
export const PANEL_PARAM = 'feedback';

/** The topic an address asks the panel to open. */
export function linkedTopic(url: string): string | null {
  const id = queryOf(url).get(PANEL_PARAM);
  return id && /^[\w-]{1,64}$/.test(id) ? id : null;
}

export interface PageName {
  /** i18n key of the page; null when `detail` names it. */
  key: string | null;
  /** The thing on a detail page ("Freelancer Max"), or the bare path when the page has no name. */
  detail: string | null;
  /** i18n key of the area a sub-page belongs to ("Admin" in "Admin · Benutzer"); absent for a page of its own. */
  parent?: string;
  /** A detail page whose address says only an id: its name alone does not tell it from the next one. */
  unnamed?: boolean;
}

/**
 * A named page: `path` and every path under it, unless `exact`. `parent` marks a real sub-page of an
 * area, so two of them never read the same in the panel (feedback #514).
 */
interface PageEntry {
  path: string;
  key: string;
  parent?: string;
  exact?: boolean;
}

const ADMIN = 'nav.adminMenu';
const HQ = 'nav.hq';

/** Page names by path prefix, most specific first. */
const PAGE_KEYS: readonly PageEntry[] = [
  { path: '/verse/news', key: 'fusionBar.place.news' },
  { path: '/verse/patches', key: 'fusionBar.place.patches' },
  { path: '/verse/gallery', key: 'fusionBar.place.gallery' },
  { path: '/verse/explorer', key: 'verse.area.starmap' },
  { path: '/verse', key: 'nav.verse' },
  { path: '/codex/refinery', key: 'fusionBar.place.refinery' },
  { path: '/codex/commodities', key: 'fusionBar.place.commodities' },
  { path: '/codex/trade-routes', key: 'fusionBar.place.tradeRoutes' },
  { path: '/codex/upcoming', key: 'fusionBar.place.upcoming' },
  { path: '/codex/keybinds', key: 'fusionBar.place.keybinds' },
  { path: '/codex/fps', key: 'fusionBar.kinds.fps' },
  { path: '/codex', key: 'nav.codex' },
  { path: '/hq/storage', key: 'hq.pages.inventar', parent: HQ },
  { path: '/hq/now', key: 'hq.pages.jetzt', parent: HQ },
  { path: '/hq/plan', key: 'hq.pages.planen', parent: HQ },
  { path: '/hq/stats', key: 'hq.pages.statistik', parent: HQ },
  { path: '/hq/mining', key: 'fusionBar.place.crewOrders', parent: HQ },
  { path: '/hq/hangar', key: 'hq.tabs.hangar', parent: HQ },
  { path: '/hq/locker', key: 'hq.tabs.locker', parent: HQ },
  { path: '/hq/ops', key: 'hq.tabs.ops', parent: HQ },
  { path: '/hq/spots', key: 'hq.tabs.spots', parent: HQ },
  { path: '/hq', key: 'nav.hq' },
  { path: '/apps/extension', key: 'fusionBar.place.extension' },
  { path: '/apps', key: 'fusionBar.place.download' },
  { path: '/settings', key: 'fusionBar.place.settings' },
  { path: '/social', key: 'fusionBar.place.social' },
  { path: '/release-notes', key: 'fusionBar.place.releaseNotes' },
  { path: BOARD_PATH, key: 'adminFeedback.title' },
  // The admin pages carry the names of their hub tiles.
  { path: '/admin/hub', key: 'adminHub.title', parent: ADMIN },
  { path: '/admin/api-tokens', key: 'adminHub.tiles.integrations.title', parent: ADMIN },
  { path: '/admin/integrations', key: 'adminHub.tiles.integrations.title', parent: ADMIN },
  { path: '/admin/telemetry', key: 'adminHub.tiles.telemetry.title', parent: ADMIN },
  { path: '/admin/translations', key: 'adminHub.tiles.translations.title', parent: ADMIN },
  { path: '/admin/events', key: 'adminHub.tiles.events.title', parent: ADMIN },
  { path: '/admin', key: 'adminHub.tiles.users.title', parent: ADMIN, exact: true },
  { path: '/admin', key: ADMIN },
];
const CODEX_KINDS: readonly string[] = ['ship', 'weapon', 'component', 'item', 'ammunition', 'manufacturer', 'blueprint', 'armor'];

function pageEntry(path: string): PageEntry | undefined {
  return PAGE_KEYS.find((e) => path === e.path || (!e.exact && path.startsWith(`${e.path}/`)));
}

function codexKind(route: string | null | undefined): string {
  const kind = queryOf(route).get('kind') ?? '';
  return CODEX_KINDS.includes(kind) ? kind : '';
}

/** The Codex page is one page per kind of its list; `/codex/index` is its old address and leads there. */
const isCodexList = (path: string): boolean => path === '/codex' || path === '/codex/index';

/** An address part a machine made (uuid, number, picture id): it says nothing to a reader. */
const isId = (seg: string): boolean => /^\d+$|^[0-9a-f]{8}-[0-9a-f-]{27}$|^(?=.*\d)[0-9a-z]{10,}$/.test(seg);

/** What a page is called in the panel; a page below a named one says both ("Social · Mollywator"). */
export function pageName(route: string | null | undefined): PageName {
  const path = routePath(route);
  const seg = path.split('/').filter(Boolean);
  if (isCodexList(path)) {
    const kind = codexKind(route);
    return { key: kind ? `codex.kinds.${kind}` : 'nav.codex', detail: null };
  }
  if (seg[0] === 'codex' && seg.length === 3 && CODEX_KINDS.includes(seg[1])) return { key: null, detail: spell(seg[2], seg[1] === 'ship') };
  const hit = pageEntry(path);
  if (!hit) return { key: null, detail: path || null };
  const below = path.slice(hit.path.length).split('/').filter(Boolean);
  if (below.some(isId)) return { key: 'feedbackDock.panel.detailPage', detail: null, parent: hit.key, unnamed: true };
  if (below.length) return { key: null, detail: spell(below[below.length - 1], false), parent: hit.key };
  return hit.parent ? { key: hit.key, detail: null, parent: hit.parent } : { key: hit.key, detail: null };
}

/**
 * The page a route's topics are counted under: its own path, so a sub-page or one ship never hides
 * under its area (#554: topics on `/hq/storage` stood under "HQ" and led to `/hq`). Filters stay out;
 * only the Codex list is a page per kind.
 */
export function pageGroup(route: string | null | undefined): string {
  const path = routePath(route);
  if (!isCodexList(path)) return path;
  const kind = codexKind(route);
  return kind ? `/codex?kind=${kind}` : '/codex';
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
  /** The page all its topics lie on (`pageGroup`); '' = topics without a page, `PANEL_TILE` = topics about the panel itself. */
  path: string;
  /** The route its name comes from (path and query). */
  route: string | null;
  /** The topic the tile leads to: what waits on this person first, then the newest. */
  lead: PanelTopic;
  /** The lead's title where the page's own name says too little (`PageName.unnamed`). */
  hint: string | null;
  topics: PanelTopic[];
  here: boolean;
  image: string | null;
  /** `image` is an author's own cut: shown whole. */
  whole: boolean;
}

/** The tile of the topics about the feedback panel itself (#561): no page of the app, so it never takes one's name or picture. */
export const PANEL_TILE = '#panel';

const tileOf = (t: PanelTopic): string => (t.panel ? PANEL_TILE : pageGroup(t.route));

/**
 * The open topics by page: the page on screen first, then the pages that wait on this person, then
 * the fullest; topics without a page close the overview. `station` narrows the tiles to the topics
 * of one step (Live included); null = every open topic.
 */
export function pageTiles(topics: readonly PanelTopic[], route: string, station: PanelStation | null = null): PageTile[] {
  const groups = new Map<string, PanelTopic[]>();
  for (const t of topics) {
    if (station ? t.station !== station : t.station === 'live') continue;
    const page = tileOf(t);
    groups.set(page, [...(groups.get(page) ?? []), t]);
  }
  // A finished topic still shows what its page looks like.
  const pictures = new Map<string, string>();
  for (const t of [...topics].sort(newestFirst)) {
    const page = tileOf(t);
    if (t.pageImage && page && !pictures.has(page)) pictures.set(page, t.pageImage);
  }
  const tiles = [...groups].map(([path, list]): PageTile => {
    const newest = [...list].sort(newestFirst);
    const lead = newest.find((t) => t.station === 'turn') ?? newest[0];
    // A tile shows the page; an author's own cut only stands in when nobody brought a picture of it.
    const shot = newest.find((t) => t.pageImage)?.pageImage ?? pictures.get(path) ?? null;
    const image = shot ?? newest.find((t) => t.image)?.image ?? null;
    return {
      path,
      route: lead.route,
      lead,
      hint: pageName(lead.route).unnamed ? lead.title : null,
      topics: list,
      here: !!path && pageGroup(route) === path,
      image,
      whole: !!image && !shot,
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
/** A small cut shown whole is enlarged at most this much, past that it only blurs. */
const WHOLE_MAX_SCALE = 2;

/**
 * Lay a picture into a frame so the reported spot is in the middle, as close up as `zoom` allows,
 * and never past the picture's edge. Only a shot of the author's whole view can be cut that way:
 * the picture's shape tells. Any other picture fills the frame from its top, or with `whole` (the
 * author's own cut, already the relevant part) lies in it complete and centred.
 *
 * `room` is the height of the frame's top part that stays in view (#516: the picture fills the whole
 * card, the text darkens the rest): the spot is centred and sized in that part, the picture still
 * covers the whole frame.
 */
export function fitPicture(image: Size, frame: Size, spot: FeedbackSpot | null, zoom: number, room = frame.h, whole = false): PictureFit | null {
  if (!(image.w > 0 && image.h > 0 && frame.w > 0 && frame.h > 0)) return null;
  const seen = Math.min(frame.h, room > 0 ? room : frame.h);
  const cover = Math.max(frame.w / image.w, frame.h / image.h);
  const at = spotShare(image, spot);
  if (!at && whole) {
    const scale = Math.min(frame.w / image.w, seen / image.h, WHOLE_MAX_SCALE);
    const width = image.w * scale;
    const height = image.h * scale;
    return { left: (frame.w - width) / 2, top: (seen - height) / 2, width, height, mark: null };
  }
  if (!at) {
    const width = image.w * cover;
    return { left: (frame.w - width) / 2, top: 0, width, height: image.h * cover, mark: null };
  }
  const close = 0.8 * Math.min(frame.w / (at.w * image.w), seen / (at.h * image.h));
  const scale = Math.min(Math.max(close, cover), cover * zoom);
  const width = image.w * scale;
  const height = image.h * scale;
  const pull = (centre: number, size: number, edge: number, view: number) => Math.min(0, Math.max(edge - size, view / 2 - centre * size));
  const left = pull(at.x + at.w / 2, width, frame.w, frame.w);
  const top = pull(at.y + at.h / 2, height, frame.h, seen);
  return { left, top, width, height, mark: { x: left + at.x * width, y: top + at.y * height, w: at.w * width, h: at.h * height } };
}

interface Share {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The visible part of the spot as a share of the picture, or null when there is nothing to cut to. */
function spotShare(image: Size, spot: FeedbackSpot | null): Share | null {
  const vp = spot?.viewport;
  const at = spotArea(spot);
  if (!vp || !at) return null;
  return Math.abs(image.w / image.h / (vp.w / vp.h) - 1) > SHAPE_TOLERANCE ? null : at;
}

/** The visible part of the spot as a share of the author's view; null for no spot, or one that is (nearly) the whole page. */
function spotArea(spot: FeedbackSpot | null | undefined): Share | null {
  const vp = spot?.viewport;
  const r = spot?.rect;
  if (!vp || !r || !(vp.w > 0 && vp.h > 0)) return null;
  const x = Math.max(0, r.x);
  const y = Math.max(0, r.y);
  const w = Math.min(vp.w, r.x + r.w) - x;
  const h = Math.min(vp.h, r.y + r.h) - y;
  if (w <= 0 || h <= 0 || (w * h) / (vp.w * vp.h) > WHOLE_PAGE_SHARE) return null;
  return { x: x / vp.w, y: y / vp.h, w: w / vp.w, h: h / vp.h };
}
