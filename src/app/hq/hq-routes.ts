/**
 * Route contract for HQ, the personal area (ships + variants, FPS sets,
 * later supplies and ops). Codex pages link into HQ and back only through
 * these helpers, so the paths and query-param names live in one place.
 *
 * Query params owned here — none collides with the codex ones (`view`,
 * `config`, `shared`, `loadout`, `kind`):
 *   `v`    — on /codex/ship/:className (shell beta off) and on /hq/hangar/:id: the personal variant (hangar config id) to show.
 *   `mine` — on /codex/:kind/:className (shell beta off): open the entity in "my copy" mode (flag, empty value).
 *   `einsatz` — on /hq/plan: open Planen on the route of this saved Einsatz.
 *   `list` — on /hq/plan: open the wish / Nachschub popup on that tab (`wish` | `nachschub`).
 */

export const HQ_ROOT = '/hq';
export const hqHangar = '/hq/hangar';
export const hqLocker = '/hq/locker';
export const hqOps = '/hq/ops';
export const hqSpots = '/hq/spots';

/**
 * Crew-Auftraege (crew work orders, Etappe B): the list `/hq/mining`, a new order `/hq/mining/new`, one order
 * `/hq/mining/:id` (the owner's or one a friend shared) and its form `/hq/mining/:id/edit`. They belong to the stop
 * Planen: {@link hqPageOfUrl} names `planen` for them, so the rail and the phone bar mark Planen.
 */
export const hqMining = '/hq/mining';
export const hqMiningNew = `${hqMining}/new`;
/** One order: `[routerLink]="hqMiningOrder(id)"`. */
export const hqMiningOrder = (id: string): string[] => [hqMining, id];
/** The form of one of the owner's orders. */
export const hqMiningEdit = (id: string): string[] => [hqMining, id, 'edit'];
/**
 * The steps of mining and salvage (`/hq/mining/find`, `/rock`, `/worth`, `/refinery`, `/sell`, `/wreck`, `/runs`), pages
 * of their own beside the orders; an order's id is a uuid, so the names never collide.
 */
export const hqIndustry = (step: string): string => `${hqMining}/${step}`;
/** The shared evening of a crew: `/hq/session`, one session `/hq/session/:id`, its invitation `/hq/session#<code>`. */
export const hqSession = '/hq/session';
/** The refinery reference in the Codex (built by the next wave); orders link to it by its address. */
export const codexRefinery = '/codex/refinery';

/**
 * The HQ pages of the beta shell (concept hq-redesign-prototype, 2026-11-29): Start is the one
 * page at `/hq`, every other page is a real route (`/hq/plan`) with one page header. Order = the
 * stops of the left-edge rail and the phone bar (round 4: "die leiste links ... koennen wir behalten"),
 * which is also the hotkey order: 1 Storage, 2 Now, 3 Plan, 4 Stats.
 */
export const HQ_PAGES = ['start', 'inventar', 'jetzt', 'planen', 'statistik'] as const;
export type HqPageId = (typeof HQ_PAGES)[number];

/** The route segment of each page after Start (English since iteration 3; `inventar` is the Lager page, `/hq/storage`). */
export const HQ_PAGE_SEGMENT: Readonly<Record<Exclude<HqPageId, 'start'>, string>> = {
  inventar: 'storage',
  planen: 'plan',
  jetzt: 'now',
  statistik: 'stats',
};

/** The German slugs of iteration 2 (and where they lead): old links keep working, they redirect to the English route. */
export const HQ_LEGACY_SEGMENT: Readonly<Record<string, Exclude<HqPageId, 'start'>>> = {
  lager: 'inventar',
  planen: 'planen',
  jetzt: 'jetzt',
  statistik: 'statistik',
};

/** Query param of Lager that shows the saved spots as a place group (`/hq/storage?spots=1`). */
export const HQ_STOCK_SPOTS_PARAM = 'spots';

/** Where the old `/hq/spots` page lives now: Lager's place selection. */
export const hqSpotsInStorage = (): string => `${HQ_ROOT}/storage?bestand=inventar&${HQ_STOCK_SPOTS_PARAM}=1`;

/** The page a route segment names (`storage` -> `inventar`); null for none / unknown. */
export function hqPageOfSegment(seg: string | null | undefined): HqPageId | null {
  const hit = (Object.entries(HQ_PAGE_SEGMENT) as [HqPageId, string][]).find(([, s]) => s === seg);
  return hit ? hit[0] : null;
}

/**
 * The HQ page a URL shows (`/hq` -> `start`, `/hq/plan?einsatz=1` -> `planen`, the crew work orders `/hq/mining/...`
 * and the shared session `/hq/session` -> `planen`); null off the five pages (`/hq/hangar/x`).
 */
export function hqPageOfUrl(url: string | null | undefined): HqPageId | null {
  if (/^\/hq\/(?:mining|session)(?:[/?#]|$)/.test(url ?? '')) return 'planen';
  const m = /^\/hq(?:\/([^/?#]+))?\/?(?:[?#]|$)/.exec(url ?? '');
  if (!m) return null;
  return m[1] === undefined ? 'start' : hqPageOfSegment(m[1]);
}

/** The path of an HQ page: `/hq` for Start, `/hq/<segment>` for the others. */
function hqPagePath(page: HqPageId): string {
  return page === 'start' ? HQ_ROOT : `${HQ_ROOT}/${HQ_PAGE_SEGMENT[page]}`;
}

/** A router link to one HQ page: `[routerLink]="l.commands" [fragment]="l.fragment"`. */
export interface HqPageLink {
  commands: string[];
  fragment: string | undefined;
  queryParams?: Record<string, string>;
}

/** Query param that opens the wish / Nachschub popup of Planen on one tab. */
export const HQ_LIST_PARAM = 'list';
export type HqListTab = 'wish' | 'nachschub';

/**
 * The Warenkorb (the wishlist as a cart dialog) is an overlay with its own URL: any page plus `?cart=1`. The shell owns
 * the dialog (`sc-wish-cart`), so a link, a reload and "open in new tab" all land on the open cart.
 */
export const CART_PARAM = 'cart';

/** `<a [routerLink]="[]" [queryParams]="cartLinkParams" queryParamsHandling="merge" preserveFragment>` - opens the cart on the current page. */
export const cartLinkParams: Readonly<Record<string, string>> = { [CART_PARAM]: '1' };

/** The cart on the HQ's Planen page (`/hq/plan?cart=1`) - for links that are not on the page the cart should open on. */
export function hqCartLink(): HqPageLink {
  return { commands: [hqPagePath('planen')], fragment: undefined, queryParams: { ...cartLinkParams } };
}

/** The link for the wish / Nachschub tabs of the old popup: the wishlist is the cart now, Nachschub lives on Planen. */
export function hqListLink(tab: HqListTab): HqPageLink {
  return tab === 'wish' ? hqCartLink() : { commands: [hqPagePath('planen')], fragment: undefined, queryParams: { [HQ_LIST_PARAM]: tab } };
}

/**
 * "In einen Nachschub": Planen opens the new-Nachschub flow with these wishlist positions picked
 * (`/hq/plan?pick=<key>~<qty>|...`). `key` is the wishlist position key (`kind:class[@for]`).
 */
export const HQ_PICK_PARAM = 'pick';

/** Query param of Planen that opens "Einsaetze vorschlagen" for one Operation (`/hq/plan?propose=<id>`, from HQ Start). */
export const HQ_PROPOSE_PARAM = 'propose';

/** The link that opens the Einsatz proposal of one Operation on Planen. */
export function hqProposeLink(operationId: string): HqPageLink {
  return { commands: [hqPagePath('planen')], fragment: undefined, queryParams: { [HQ_PROPOSE_PARAM]: operationId } };
}

export function hqNachschubPickLink(picks: readonly { key: string; qty: number }[]): HqPageLink {
  // Repeated params cannot ride in a Record; one comma-free joined value does (`~` and `|` never occur in a key).
  return { commands: [hqPagePath('planen')], fragment: undefined, queryParams: { [HQ_PICK_PARAM]: picks.map((p) => `${p.key}~${p.qty}`).join('|') } };
}

/** The picks a `pick` value names (see {@link hqNachschubPickLink}); malformed entries are dropped. */
export function hqPicksOf(v: string | null | undefined): { key: string; qty: number }[] {
  const out: { key: string; qty: number }[] = [];
  for (const part of (v ?? '').split('|')) {
    const at = part.lastIndexOf('~');
    if (at <= 0) continue;
    const qty = Number(part.slice(at + 1));
    if (Number.isFinite(qty) && qty >= 1) out.push({ key: part.slice(0, at), qty: Math.round(qty) });
  }
  return out;
}

/** The tab a `list` query value names; null for none / unknown. */
export function hqListTabOf(v: string | null | undefined): HqListTab | null {
  return v === 'wish' || v === 'nachschub' ? v : null;
}

/**
 * HQ Bestand (page `inventar`) deep links - the contract for the header quick access ("Gesamtes Inventar") and the Codex
 * search ("Inventar" node): `/hq?bestand=inventar&cat=weapons&focus=<className>#inventar`.
 *   `bestand` - the tab: `inventar` (default) | `alles` | `hangar` | `sammlung`
 *   `cat`     - Inventar filter, a stock category (`weapons` | `armor` | `materials` | `other`); carried from the page type
 *   `focus`   - a class name (or name) to bring on screen and mark in that tab
 */
export const HQ_STOCK_TAB_PARAM = 'bestand';
export const HQ_STOCK_CAT_PARAM = 'cat';
export const HQ_STOCK_FOCUS_PARAM = 'focus';
/** Bestand filter state beside `cat` (brief f7): the sub-kind, the place, the Hangar origin/role and the Sammlung kind. */
export const HQ_STOCK_SUB_PARAM = 'sub';
export const HQ_STOCK_PLACE_PARAM = 'ort';
/** Tab order on the page: Alles · Inventar · Hangar · Sammlung (the default for a link without `bestand` stays Inventar). */
export const HQ_STOCK_TABS = ['alles', 'inventar', 'hangar', 'sammlung'] as const;
export type HqStockTab = (typeof HQ_STOCK_TABS)[number];

export function hqStockTabOf(v: string | null | undefined): HqStockTab | null {
  return (HQ_STOCK_TABS as readonly string[]).includes(v ?? '') ? (v as HqStockTab) : null;
}

/** The link to HQ Bestand: `[routerLink]="l.commands" [fragment]="l.fragment" [queryParams]="l.queryParams"`. */
export function hqStockLink(opts: { tab?: HqStockTab; cat?: string | null; sub?: string | null; focus?: string | null } = {}): HqPageLink {
  const q: Record<string, string> = {};
  if (opts.tab) q[HQ_STOCK_TAB_PARAM] = opts.tab;
  if (opts.cat) q[HQ_STOCK_CAT_PARAM] = opts.cat;
  if (opts.sub) q[HQ_STOCK_SUB_PARAM] = opts.sub;
  if (opts.focus) q[HQ_STOCK_FOCUS_PARAM] = opts.focus;
  return { commands: [hqPagePath('inventar')], fragment: undefined, queryParams: q };
}

export function hqPage(page: HqPageId): HqPageLink {
  return { commands: [hqPagePath(page)], fragment: undefined };
}

/** The href of an HQ page (`/hq`, `/hq/plan`). */
export function hqPageHref(page: HqPageId): string {
  return hqPagePath(page);
}

/** The href that opens exactly the route of one saved Einsatz on Planen. */
export function hqEinsatzHref(id: string): string {
  return `${hqPagePath('planen')}?${HQ_EINSATZ_PARAM}=${encodeURIComponent(id)}`;
}

/** Fragments that older links carry (`/hq#planen` from the five-page landing, `#bestand` = Lager); they redirect to the page's route. */
const HQ_FRAGMENT_ALIASES: Readonly<Record<string, HqPageId>> = { bestand: 'inventar' };

/** The page a URL fragment names; null for none / unknown (Start is "no fragment"). Old aliases still resolve. */
export function hqPageOfFragment(fragment: string | null | undefined): HqPageId | null {
  const f = (fragment ?? '').replace(/^#/, '');
  if (Object.prototype.hasOwnProperty.call(HQ_FRAGMENT_ALIASES, f)) return HQ_FRAGMENT_ALIASES[f];
  return (HQ_PAGES as readonly string[]).includes(f) ? (f as HqPageId) : null;
}

/** Query-param names of the HQ contract. */
export const HQ_EINSATZ_PARAM = 'einsatz';
export const HQ_VARIANT_PARAM = 'v';
export const HQ_MINE_PARAM = 'mine';

/** A router link: `[routerLink]="l.commands" [queryParams]="l.queryParams"`. */
export interface HqLink {
  commands: string[];
  queryParams: Record<string, string>;
}

/**
 * The HQ page of one of the reader's own ships (shell beta): the Codex ship view in place under
 * HQ ▸ Hangar, showing variant `configId` (`?v=`) or the active one when omitted.
 */
export function hqShipLink(hangarShipId: string, configId?: string | null): HqLink {
  return { commands: [hqHangar, hangarShipId], queryParams: configId ? { [HQ_VARIANT_PARAM]: configId } : {} };
}

/**
 * The page of one of the reader's own ships. Without the shell beta: the personal Codex view of its
 * active (else first) variant, or the ship's Codex page when it has none. With it (`hq`): the ship's
 * HQ page, which `/hq/hangar/:id` renders in place.
 */
export function ownShipLink(
  ship: { id: string; shipClassName: string },
  configs: readonly { id: string; isActive: boolean }[],
  hq = false,
): HqLink {
  const cfg = configs.find((c) => c.isActive) ?? configs[0];
  if (hq) return hqShipLink(ship.id, cfg?.id);
  return cfg ? personalShipLink(ship.shipClassName, cfg.id) : personalItemLink('ship', ship.shipClassName);
}

/** One variant of one of the reader's ships: its HQ page under the shell beta, else the personal Codex view. */
export function ownVariantLink(
  ship: { id: string; shipClassName: string },
  configId: string,
  hq = false,
): HqLink {
  return hq ? hqShipLink(ship.id, configId) : personalShipLink(ship.shipClassName, configId);
}

/**
 * Entry of the `/hq/hangar/:id` page for callers that hold nothing but a hangar ship id. Without the
 * shell beta that route redirects to the ship's personal Codex view (old bookmarks), with it the route
 * renders the ship. Callers with the ship itself use {@link ownShipLink}.
 */
export const hangarRedirectLink = (id: string): string[] => [hqHangar, id];

/** One FPS/role set in the locker. */
export const hqSet = (id: string): string[] => [hqLocker, id];

/** The codex ship page showing one of the user's own variants. */
export function personalShipLink(className: string, configId: string): HqLink {
  return { commands: ['/codex/ship', className], queryParams: { [HQ_VARIANT_PARAM]: configId } };
}

/** The codex page of an entity in "mine" mode; under the shell beta (`plain`) Codex has no such mode, so the plain page. */
export function personalItemLink(kind: string, className: string, plain = false): HqLink {
  return { commands: ['/codex', kind, className], queryParams: plain ? {} : { [HQ_MINE_PARAM]: '' } };
}
