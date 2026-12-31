import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { AccountPrefsService } from '../../core/account-prefs.service';
import { AuthService } from '../../auth/auth.service';
import { toErrorKey } from '../../core/describe-error';
import { logWarn } from '../../core/log';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { NewsService } from '../../news/news.service';
import { patchLabel, releaseLabel } from '../../core/patch-label';
import { patchLineOf } from '../../news/patch-notes';
import { isEditionRecord } from '../../news/patch-new-ships';
import { CodexBuildDiffService } from '../codex-build-diff.service';
import {
  CodexKind,
  CodexListRow,
  CodexService,
  ComponentKeyStats,
  manufacturerLabel,
  pickLocalized,
  toLang,
} from '../codex.service';
import { UpcomingShipsService, normalizeShipName } from '../upcoming-ships.service';
import { comparePatchVersion, formatNumber, humanizeClassName } from '../codex-format';
import { shipAnchorPorts, shipAnchorPositions } from './codex-landing-values';
import { loadoutAnchorPorts, loadoutComponentClasses, loadoutValues, withLoadoutClassStats } from './codex-landing-loadout';

/** Real hardpoint anchors of a ship's callouts (cx-anchors) — flight and loadout set: candidate ports + their codex positions. */
function shipAnchors(payload: unknown): Pick<LandingItem, 'anchorPorts' | 'anchorPositions'> {
  const anchorPorts = { ...shipAnchorPorts(payload), ...loadoutAnchorPorts(payload) };
  return { anchorPorts, anchorPositions: shipAnchorPositions(payload, anchorPorts) };
}
import {
  LANDING_CATEGORIES,
  LandingCategory,
  LandingCodex,
  LandingCodexCategory,
  LandingCodexEntry,
  LandingFact,
  LandingItem,
  LandingOverviewField,
  LandingPaint,
  LandingValue,
  PatchSummaryView,
  RSI_PATCH_NOTES_OVERVIEW_URL,
} from './codex-landing-data.types';

/** Account pref (`profiles.ui_prefs`, via `set_ui_pref`) holding the patch version whose News the user opened last. */
export const NEWS_SEEN_PREF_KEY = 'codex.newsSeen';
/** A paint younger than this counts as "neu". */
export const NEW_PAINT_DAYS = 30;
export const MAX_TOP_VALUES = 7;
/** Newly announced ships listed under the new flight-ready ones in the Codex list. */
export const ANNOUNCED_IN_LIST = 2;
/** Ship payload keys the cohort comparison reads: SHIP_VALUES paths, hull length (dimensions) and the stock loadout. */
const COHORT_SHIP_KEYS: readonly string[] = ['flight', 'hull', 'armorHp', 'cargoScu', 'crew', 'dimensions', 'defaultLoadout'];
/** Payload keys topValuesFor reads for every non-ship category. */
const COHORT_STAT_KEYS: readonly string[] = ['weaponParams', 'stats'];
/** Lists are read as far as one request goes: what is new or changed further down must still count. */
const FULL_LIST_LIMIT = 1000;
/**
 * "Werkzeug" = the ship utility heads of the weapon taxonomy
 * (`codex-weapon-taxonomy.ts`, group `utility`): tractor/towing beam, salvage head.
 */
export const TOOL_ATTACH_TYPES: readonly string[] = ['TractorBeam', 'TowingBeam', 'SalvageHead'];

/** Entries of a category with nothing new that the list offers to discover (the pane shows as many as fit). */
const DISCOVER_ENTRIES = 16;
/** Earlier-patch entries per category at most: the pane never shows more rows than {@link DISCOVER_ENTRIES} of them anyway. */
const EARLIER_ENTRIES = 16;

const KIND_OF: Record<LandingCategory, CodexKind> = {
  ship: 'ship',
  fpsWeapon: 'weapon',
  armor: 'item',
  component: 'component',
  tool: 'weapon',
};

// ── pure helpers (exported for the spec) ──────────────────────────────────────

/**
 * First candidate that is new in this patch; else the first candidate (an
 * empty set: no earlier build, or nothing new).
 */
export function pickNewest(candidates: readonly string[], added: ReadonlySet<string>): string | null {
  return candidates.find((c) => added.has(c)) ?? candidates[0] ?? null;
}

/**
 * Drops the re-filed records: a class name new in this patch whose display name an entry
 * that is not new carries too. 5.0 filed the Caterpillar's Command Module a second time
 * (`DRAK_Command_Module_Collector_Industrial`), which made the old module "neu" (feedback
 * #569). The known record stays and stands for the name.
 */
export function withoutRefiled<T extends Pick<CodexListRow, 'nameLocalized' | 'classNameSlug'>>(
  rows: readonly T[],
  added: ReadonlySet<string>,
): T[] {
  const known = new Set(rows.filter((r) => !added.has(r.classNameSlug)).map(nameKey));
  return rows.filter((r) => !added.has(r.classNameSlug) || !known.has(nameKey(r)));
}

/**
 * What the patch did to a category's rows, each row in one group only: new ones first, then
 * new editions of known hulls (ships only: Wikelo specials, no new ships), then the rows
 * whose values changed.
 */
export function freshPool(
  category: LandingCategory,
  rows: CodexListRow[],
  addedIds: ReadonlySet<string>,
  changedIds: ReadonlySet<string>,
): CategoryPool {
  const isEdition = (r: CodexListRow) => category === 'ship' && isEditionRecord(r);
  const recorded = rows.filter((r) => addedIds.has(r.classNameSlug));
  const added = recorded.filter((r) => !isEdition(r));
  const editions = recorded.filter(isEdition);
  const updated = rows.filter((r) => changedIds.has(r.classNameSlug) && !addedIds.has(r.classNameSlug));
  const ids = (list: CodexListRow[]) => new Set(list.map((r) => r.classNameSlug));
  return { rows, fresh: [...added, ...editions, ...updated], added: ids(added), editions: ids(editions), updated: ids(updated) };
}

/**
 * The row's real display name, or null when the extract carries none: no localised name,
 * an unresolved `@item_Name…` key, the game's "! … NOT FOUND !" marker, or the class name
 * itself. 4.10.3 brought dozens of such records (ship thrusters, cargo grids, unreleased
 * weapon tints) - shown as their key names, they flooded "neu in" (feedback #360).
 */
export function landingName(r: Pick<CodexListRow, 'nameLocalized' | 'classNameSlug'>): string | null {
  const n = (r.nameLocalized ?? '').trim();
  if (!n || n.startsWith('@') || n.startsWith('!') || n.toLowerCase() === r.classNameSlug.toLowerCase()) return null;
  return n;
}

/**
 * The rows a category may show on the landing: outside ships only records with a real
 * name (an unnamed component or weapon is engine plumbing or unfinished - the game never
 * shows it either). A ship stays, its name falls back to {@link entryName}.
 */
export function namedRows<T extends Pick<CodexListRow, 'nameLocalized' | 'classNameSlug'>>(
  category: LandingCategory,
  rows: readonly T[],
): T[] {
  return category === 'ship' ? [...rows] : rows.filter((r) => landingName(r) !== null);
}

/** Name of a list entry: the display name, else the humanised class name, never the raw key. */
export function entryName(r: Pick<CodexListRow, 'nameLocalized' | 'classNameSlug'>): string {
  return landingName(r) ?? humanizeClassName(r.classNameSlug);
}

/** Display name used to spot the same ship listed under two class names. */
function nameKey(r: Pick<CodexListRow, 'nameLocalized' | 'classNameSlug'>): string {
  return (r.nameLocalized ?? r.classNameSlug).trim().toLowerCase();
}

const DISPLAY_COPY = /_Display$/i;

/**
 * One row per display name, first-occurrence order. The catalog carries showroom
 * copies (<Ship>_Display: same name, no hull skins) next to the flyable ship;
 * the flyable row represents the group, so the holotable finds its 3D hull and
 * the filmstrip does not show the ship twice.
 */
export function dedupeByName<T extends Pick<CodexListRow, 'nameLocalized' | 'classNameSlug'>>(rows: readonly T[]): T[] {
  const best = new Map<string, T>();
  for (const r of rows) {
    const k = nameKey(r);
    const cur = best.get(k);
    if (!cur || (DISPLAY_COPY.test(cur.classNameSlug) && !DISPLAY_COPY.test(r.classNameSlug))) best.set(k, r);
  }
  return [...best.values()];
}

const SHIP_VALUES: readonly { path: string; unit: LandingValue['unit'] }[] = [
  { path: 'flight.scmSpeed', unit: 'm/s' },
  { path: 'flight.maxSpeed', unit: 'm/s' },
  { path: 'hull.hp', unit: 'hp' },
  { path: 'armorHp', unit: 'hp' },
  { path: 'cargoScu', unit: 'scu' },
  { path: 'crew.size', unit: null },
  { path: 'hull.mass', unit: 'kg' },
];

/** Keys of physics plumbing values: shown only after every headline value. */
const PHYSICS_PLUMBING = /mass|damping|spawn|zero.?g|scale|collision/i;

function readPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Up to {@link MAX_TOP_VALUES} numeric values of an item. Ships use a curated
 * list (speed, hull, armour, cargo, crew, mass); every other category takes the
 * non-zero numeric scalars of `weaponParams` and the `stats.<group>.<key>` maps
 * in payload order — the extractor already orders them by relevance. Missing
 * data yields fewer values, never zeros.
 */
export function topValuesFor(category: LandingCategory, payload: unknown): LandingValue[] {
  const out: LandingValue[] = [];
  if (category === 'ship') {
    for (const { path, unit } of SHIP_VALUES) {
      const v = readPath(payload, path);
      if (isNum(v) && v !== 0) out.push({ key: path, value: v, unit });
    }
    return out.slice(0, MAX_TOP_VALUES);
  }
  const p = (payload ?? {}) as { weaponParams?: Record<string, unknown>; stats?: Record<string, Record<string, unknown>> };
  for (const [k, v] of Object.entries(p.weaponParams ?? {})) {
    if (isNum(v) && v !== 0) out.push({ key: `weaponParams.${k}`, value: v, unit: null });
  }
  for (const [group, values] of Object.entries(p.stats ?? {})) {
    if (group === 'ItemResourceComponentParams') continue; // energy plumbing, not a headline value
    for (const [k, v] of Object.entries(values ?? {})) {
      if (isNum(v) && v !== 0) out.push({ key: `stats.${group}.${k}`, value: v, unit: null });
    }
  }
  // Physics plumbing (mass, damping, spawn box, collision log size) is real data but nothing a reader
  // compares, so the sheet never shows it — fewer rows beat a sheet of engine internals.
  return out.filter((v) => !PHYSICS_PLUMBING.test(v.key)).slice(0, MAX_TOP_VALUES);
}

/** Ship values where more is better; every other ship value (crew, mass) is neutral. */
const SHIP_HIGHER_IS_BETTER: ReadonlySet<string> = new Set(['flight.scmSpeed', 'flight.maxSpeed', 'hull.hp', 'armorHp', 'cargoScu']);
/** A class needs at least this many members, else the whole category is the class. */
export const MIN_CLASS_SIZE = 3;

/**
 * The item's class: ships of the same role (or, for a rare role, of a
 * similar hull length), other items of the same size —
 * the whole category when that group is smaller than {@link MIN_CLASS_SIZE}.
 */
export function classCohort<T extends Pick<CodexListRow, 'role' | 'size'> & { payload?: unknown }>(
  category: LandingCategory,
  target: Pick<CodexListRow, 'role' | 'size'> & { payload?: unknown },
  rows: readonly T[],
): readonly T[] {
  let same: T[] = [];
  if (category === 'ship') {
    if (target.role) same = rows.filter((r) => r.role === target.role);
    // A role with too few ships must not fall back to the whole fleet: a snub
    // against capital ships reads "−97 %" on every value. Ships of a similar
    // hull length are the class then.
    if (same.length < MIN_CLASS_SIZE) {
      const len = hullLength(target.payload);
      if (len) same = rows.filter((r) => {
        const l = hullLength(r.payload);
        return l !== null && l >= len / SIZE_BAND && l <= len * SIZE_BAND;
      });
    }
  } else if (target.size !== null && target.size !== undefined) {
    same = rows.filter((r) => r.size === target.size);
  }
  return same.length >= MIN_CLASS_SIZE ? same : rows;
}

/** Ships within this factor of the target's hull length form its size class. */
const SIZE_BAND = 1.5;

function hullLength(payload: unknown): number | null {
  const len = (payload as { dimensions?: { length?: unknown } | null } | null)?.dimensions?.length;
  return isNum(len) && len > 0 ? len : null;
}

/**
 * Adds the class mean, the class maximum and the direction to every value.
 * Only members that carry the value count (a missing value is no zero); with
 * fewer than two such members the value gets no comparison.
 */
export function withClassStats(
  category: LandingCategory,
  values: readonly LandingValue[],
  cohort: readonly Pick<CodexListRow, 'payload'>[],
): LandingValue[] {
  return values.map((v) => {
    const nums = cohort.map((r) => readPath(r.payload, v.key)).filter((n): n is number => isNum(n) && n !== 0);
    const higherIsBetter = category === 'ship' && SHIP_HIGHER_IS_BETTER.has(v.key) ? true : null;
    if (nums.length < 2) return { ...v, classAvg: null, classMax: null, higherIsBetter };
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    return { ...v, classAvg: avg, classMax: Math.max(...nums), higherIsBetter };
  });
}

/** Size facts: L/W/H from the ship's bounding box, the size class for everything else. Unknown facts are left out. */
export function factsFor(category: LandingCategory, payload: unknown, size: number | null | undefined): LandingFact[] {
  if (category === 'ship') {
    const dim = (payload as { dimensions?: { length?: number; width?: number; height?: number } | null } | null)?.dimensions;
    const out: LandingFact[] = [];
    for (const id of ['length', 'width', 'height'] as const) {
      const v = dim?.[id];
      if (isNum(v) && v > 0) out.push({ id, value: `${formatNumber(v, undefined, 1)} m` });
    }
    return out;
  }
  return size === null || size === undefined ? [] : [{ id: 'size', value: `S${size}` }];
}

/** Overview fields per category (brief A5). Values are display text; `type`-like ones are raw catalog tokens humanised by wave 2 if null-safe. */
export function overviewFor(
  category: LandingCategory,
  row: Pick<CodexListRow, 'size' | 'grade' | 'subType' | 'attachType' | 'weaponClass' | 'componentKind' | 'role'>,
  manufacturer: string | null,
  roleText: string | null,
): LandingOverviewField[] {
  const size = row.size === null || row.size === undefined ? null : `S${row.size}`;
  switch (category) {
    case 'ship':
      return [
        { id: 'role', value: roleText },
        { id: 'size', value: null }, // ship size class: wave 2 derives it from crew/dimensions if wanted
        { id: 'manufacturer', value: manufacturer },
      ];
    case 'fpsWeapon':
    case 'tool':
      return [
        { id: 'type', value: row.subType ?? row.attachType },
        { id: 'size', value: size },
        { id: 'manufacturer', value: manufacturer },
      ];
    case 'armor':
      return [
        { id: 'part', value: row.attachType?.replace(/^Char_Armor_/, '') ?? row.subType },
        { id: 'class', value: row.grade },
        { id: 'manufacturer', value: manufacturer },
      ];
    case 'component':
      return [
        { id: 'type', value: row.componentKind },
        { id: 'size', value: size },
        { id: 'class', value: row.grade },
      ];
  }
}

/** Paint recency and the "neu" flag. */
export function paintRecency(releasedAt: string | null, firstSeenAt: string): string {
  return releasedAt ?? firstSeenAt;
}

export function isNewPaint(recencyAt: string, now = Date.now()): boolean {
  const t = Date.parse(recencyAt);
  return Number.isFinite(t) && now - t <= NEW_PAINT_DAYS * 86_400_000;
}

/** Newest first, ties by name — the order never depends on any selection. */
export function sortPaints(paints: readonly LandingPaint[]): LandingPaint[] {
  return [...paints].sort((a, b) => Date.parse(b.recencyAt) - Date.parse(a.recencyAt) || a.name.localeCompare(b.name));
}

/** An earlier patch's group header: "4.9", or the exact release while it belongs to the current patch ("4.10.2" under 4.10.3). */
export function earlierLabel(earlier: string, current: string): string {
  return patchLabel(earlier) === patchLabel(current) ? releaseLabel(earlier) : patchLabel(earlier);
}

/** Thread of exactly this patch, else the newest LIVE/any thread of its line, else null. */
export function pickPatchThread(
  groups: readonly { line: string; entries: readonly { version: string; stage: string | null; hotfix?: boolean; item: { url: string } }[] }[],
  patchVersion: string,
): { url: string; exact: boolean } | null {
  const group = groups.find((g) => g.line === patchLineOf(patchVersion));
  if (!group) return null;
  // Our build says "5.0.0", RSI's thread "5.0": the same release. Its LIVE notes come before its test builds.
  const same = group.entries.filter((e) => !!e.version && comparePatchVersion(e.version, patchVersion) === 0);
  const exact = same.find((e) => e.stage === 'live' && !e.hotfix) ?? same[0];
  if (exact) return { url: exact.item.url, exact: true };
  const live = group.entries.find((e) => e.stage === 'live') ?? group.entries[0];
  return live ? { url: live.item.url, exact: false } : null;
}

interface CategoryPool {
  rows: CodexListRow[];
  fresh: CodexListRow[];
  /** Class names of the pool rows that are new in this patch. */
  added: ReadonlySet<string>;
  /** Class names of the pool rows that are new editions of a known hull. */
  editions: ReadonlySet<string>;
  /** Class names of the pool rows that are updated, not new. */
  updated: ReadonlySet<string>;
}

/**
 * Data contract of the new Codex landing (concept 2026-10-29-codex-landing-neu).
 * Components only render what this service returns; all queries, fallbacks and
 * error mapping live here. See docs/concepts/2026-10-29-codex-landing-neu/briefs/contract-w1.md.
 *
 * Every async method resolves (never rejects): a failure sets {@link error}
 * to an `errors.*` key and yields the empty value (`null` / `[]`), so the page
 * can show an error state with retry instead of the empty state.
 */
@Injectable({ providedIn: 'root' })
export class CodexLandingDataService {
  private readonly codex = inject(CodexService);
  private readonly diff = inject(CodexBuildDiffService);
  private readonly upcoming = inject(UpcomingShipsService);
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly prefs = inject(AccountPrefsService);
  private readonly news = inject(NewsService);
  private readonly translate = inject(TranslateService);

  /** `errors.*` i18n key of the last failed read; null when fine. */
  readonly error = signal<string | null>(null);

  private readonly _summary = signal<PatchSummaryView | null>(null);
  /** Patch summary of the current LIVE build, language-aware; null = none (hide the News button). */
  readonly patchSummary = computed(() => this._summary());

  /** True when a summary exists, the user is signed in, prefs are loaded and this patch was not yet opened. */
  readonly newsUnread = computed(() => {
    const s = this._summary();
    const p = this.prefs.prefs();
    if (!s || !this.auth.user() || p === null) return false;
    return p[NEWS_SEEN_PREF_KEY] !== s.patchVersion;
  });

  private newestCache = new Map<string, Promise<LandingItem | null>>();
  private poolCache = new Map<string, Promise<CategoryPool>>();
  private byClassCache = new Map<string, Promise<LandingItem | null>>();

  // ── newest item per category ───────────────────────────────────────────────

  /** Newest flight-ready item of each category, rotation order; categories without data are omitted. */
  async rotationItems(): Promise<LandingItem[]> {
    // The memos are keyed on the build: asked before it is known, they would read every catalogue twice.
    // A failed lookup is not decided here, each category meets it itself.
    await this.codex.loadCurrentBuild().catch(() => null);
    const all = await Promise.all(LANDING_CATEGORIES.map((c) => this.newestItem(c)));
    return all.filter((i): i is LandingItem => i !== null);
  }

  /** Newest flight-ready item of one category (memoised per build + category), or null. */
  newestItem(category: LandingCategory): Promise<LandingItem | null> {
    const key = `${this.codex.build()?.id ?? ''}:${category}`;
    let hit = this.newestCache.get(key);
    if (!hit) {
      // One quiet retry: the catalog read is heavy, an odd 5xx would otherwise drop the category from the rotation.
      hit = this.loadNewest(category)
        .catch(() => new Promise<void>((r) => setTimeout(r, 700)).then(() => this.loadNewest(category)))
        .catch((err) => {
          this.newestCache.delete(key);
          this.error.set(toErrorKey('codex-landing', `newest ${category}`, err));
          return null;
        });
      this.newestCache.set(key, hit);
    }
    return hit;
  }

  private async candidates(category: LandingCategory): Promise<CodexListRow[]> {
    switch (category) {
      case 'ship': {
        // New-this-patch first; the full list follows so a showroom copy that is new
        // can be swapped for its flyable sibling (see dedupeByName).
        const added = await this.diff.addedShipsMemo();
        const all = (await this.codex.listByKind('ship', { limit: FULL_LIST_LIMIT, payload: ['dimensions'] })).rows;
        return added.length ? [...added, ...all] : all;
      }
      case 'fpsWeapon':
        // Lean: the pick needs names and columns only; the payload (~10 kB per armour row
        // to detoast) comes from getDetail for the one item shown. Full armour read: ~2 s
        // per page, three side by side hit the 8 s timeout (57014).
        return this.codex.listFpsCatalog('weapon', false, true);
      case 'armor':
        return this.codex.listFpsCatalog('armor', false, true);
      case 'component':
        return (await this.codex.listByKind('component', { limit: FULL_LIST_LIMIT, payload: 'none' })).rows;
      case 'tool':
        return (
          await this.codex.listByKind('weapon', { weaponClass: 'Ship', attachTypeIn: [...TOOL_ATTACH_TYPES], limit: FULL_LIST_LIMIT, payload: 'none' })
        ).rows;
    }
  }

  /** Candidates of a category (deduped, no variants) and the ones new in this patch — memoised per build. */
  private pool(category: LandingCategory): Promise<CategoryPool> {
    const key = `${this.codex.build()?.id ?? ''}:${category}`;
    let hit = this.poolCache.get(key);
    if (!hit) {
      hit = this.loadPool(category);
      hit.catch(() => this.poolCache.delete(key));
      this.poolCache.set(key, hit);
    }
    return hit;
  }

  private async loadPool(category: LandingCategory): Promise<CategoryPool> {
    const candidates = namedRows(category, (await this.candidates(category)).filter((r) => !r.isVariant));
    const news = await this.diff.patchFresh(KIND_OF[category]);
    const added = new Set(news.added);
    return freshPool(category, dedupeByName(withoutRefiled(candidates, added)), added, new Set(news.changed));
  }

  private async loadNewest(category: LandingCategory): Promise<LandingItem | null> {
    const pool = await this.pool(category);
    const className = pickNewest(pool.rows.map((r) => r.classNameSlug), pool.added.size ? pool.added : pool.editions);
    if (!className) return null;
    return this.buildItem(category, className, pool);
  }

  /**
   * A chosen entry of the Codex list on the table (B2.1): the same item card
   * as the newest one, by class name. Memoised per build + category + entry;
   * null when the entry is not in the category's pool or has no detail row.
   */
  itemByClass(category: LandingCategory, className: string): Promise<LandingItem | null> {
    const key = `${this.codex.build()?.id ?? ''}:${category}:${className}`;
    let hit = this.byClassCache.get(key);
    if (!hit) {
      hit = this.pool(category)
        .then((pool) => (pool.rows.some((r) => r.classNameSlug === className) ? this.buildItem(category, className, pool) : null))
        .catch((err) => {
          this.byClassCache.delete(key);
          logWarn('codex-landing', 'entry on the table failed', { category, className, error: err });
          return null;
        });
      this.byClassCache.set(key, hit);
    }
    return hit;
  }

  private async buildItem(category: LandingCategory, className: string, pool: CategoryPool): Promise<LandingItem | null> {
    const kind = KIND_OF[category];
    const { rows, added } = pool;
    const detail = await this.codex.getDetail(kind, className);
    if (!detail) return null;
    const lang = toLang(this.translate.getCurrentLang() || this.translate.getFallbackLang());
    const listRow = rows.find((r) => r.classNameSlug === className) as CodexListRow;
    const row = { ...listRow, payload: detail.payload };
    const payload = detail.payload as { name?: unknown; vehicleName?: unknown; previewImage?: string | null } | null;
    // A language without the string carries the raw `@…` key: then the list row's name.
    const localized = pickLocalized((payload?.vehicleName ?? payload?.name) as never, lang);
    const name = landingName({ nameLocalized: localized || null, classNameSlug: className }) ?? entryName(listRow);
    const manufacturer = manufacturerLabel(row, lang);
    const roleKey = category === 'ship' ? ((detail.payload as { role?: string | null })?.role ?? listRow.role) : null;
    const roleText = roleKey ? ((await this.codex.resolveLocaleKeys([roleKey], lang)).get(roleKey) ?? null) : null;
    const overview = overviewFor(category, listRow, manufacturer, roleText);
    const cohort = await this.withCohortPayloads(category, kind, classCohort(category, row, rows));
    return {
      category,
      kind,
      className,
      name,
      eyebrow: { manufacturer, descriptor: overview.find((f) => f.id === 'role' || f.id === 'type' || f.id === 'part')?.value ?? null },
      detailRoute: ['/codex', kind, className],
      imageUrl: category === 'ship' ? await this.rsiShipImage(name) : null,
      previewUrl: this.codex.previewUrl(payload?.previewImage ?? null),
      overview,
      topValues: withClassStats(category, topValuesFor(category, detail.payload), cohort),
      facts: factsFor(category, detail.payload, listRow.size),
      // "Neu" on the table only for what is new: an updated item is not.
      fresh: added.has(className),
      ...(category === 'ship' ? { ...shipAnchors(detail.payload), loadoutValues: await this.loadoutFor(detail.payload, cohort) } : {}),
    };
  }

  /**
   * Gives the class cohort the payload keys its comparison reads. The candidate
   * list is read without payload (200 ships were ~1.3 MB gzipped); only the
   * cohort (the target's role or size class) needs them, so only it fetches
   * them, by JSON path. FPS gear stays lean as before (its cohort has no payload).
   */
  private async withCohortPayloads(
    category: LandingCategory,
    kind: CodexKind,
    cohort: readonly CodexListRow[],
  ): Promise<readonly CodexListRow[]> {
    if (category === 'fpsWeapon' || category === 'armor') return cohort;
    const keys = category === 'ship' ? COHORT_SHIP_KEYS : COHORT_STAT_KEYS;
    const picked = await this.codex.getPayloadKeys(kind, cohort.map((r) => r.classNameSlug), keys);
    return cohort.map((r) => ({ ...r, payload: { ...((r.payload as object | null) ?? {}), ...picked.get(r.classNameSlug) } }));
  }

  /**
   * The loadout callout set of a ship (#884) with its class comparison: the
   * component stats of the ship and its cohort in one lean read. A failed read
   * yields only the weapon value (it needs no stats), never an error state —
   * the flight set stays the default either way.
   */
  private async loadoutFor(payload: unknown, cohort: readonly Pick<CodexListRow, 'payload'>[]): Promise<LandingValue[]> {
    const names = [payload, ...cohort.map((r) => r.payload)].flatMap(loadoutComponentClasses);
    let stats: ReadonlyMap<string, ComponentKeyStats> = new Map();
    try {
      stats = await this.codex.getComponentKeyStats(names);
    } catch (err) {
      logWarn('codex-landing', 'loadout stats failed', err);
    }
    return withLoadoutClassStats(
      loadoutValues(payload, stats),
      cohort.map((r) => loadoutValues(r.payload, stats)),
    );
  }

  // ── Codex list: new items per category ────────────────────────────────────

  /**
   * New and updated items of the current patch per category (rotation order),
   * all of them: the pane decides how many it shows. Ships also list
   * newly announced RSI ships (tagged, not counted as new). Never rejects: a
   * category that fails comes back empty and sets {@link error}.
   */
  async codexNews(): Promise<LandingCodex> {
    const build = await this.codex.loadCurrentBuild().catch(() => null);
    const patch = build?.patchVersion ?? null;
    const categories = await Promise.all(
      LANDING_CATEGORIES.map(async (category): Promise<LandingCodexCategory> => {
        try {
          // One quiet retry, as for the rotation: the catalog read is heavy, and an odd
          // timeout used to empty the category here while the rotation recovered (#318).
          const { rows, fresh, updated, added, editions } = await this.pool(category).catch(
            () => new Promise<void>((r) => setTimeout(r, 700)).then(() => this.pool(category)),
          );
          // Nothing new: the list shows entries of the category to discover instead of an empty middle.
          const discover = fresh.length === 0;
          const ready: LandingCodexEntry[] = (discover ? rows.slice(0, DISCOVER_ENTRIES) : fresh).map((r) => ({
            id: r.classNameSlug,
            name: entryName(r),
            route: ['/codex', KIND_OF[category], r.classNameSlug],
            announced: false,
            ...(updated.has(r.classNameSlug) ? { updated: true } : {}),
            ...(added.has(r.classNameSlug) ? { isNew: true } : {}),
            ...(editions.has(r.classNameSlug) ? { edition: true } : {}),
          }));
          let announced: LandingCodexEntry[] = [];
          if (category === 'ship') {
            await this.upcoming.ensureLoaded().catch(() => undefined);
            const ids = this.upcoming.newIds();
            announced = this.upcoming
              .concept()
              .filter((s) => ids.has(s.id))
              .map((s) => ({ id: s.id, name: s.name, route: ['/codex', 'upcoming', s.id], announced: true }));
          }
          const earlier = await this.earlierEntries(category, rows, patch, new Set(fresh.map((r) => r.classNameSlug)));
          return {
            category,
            count: added.size,
            updated: updated.size,
            ...(discover ? { discover: true } : {}),
            entries: [...ready, ...announced.slice(0, ANNOUNCED_IN_LIST)],
            announced: announced.length,
            ...(earlier.length ? { earlier } : {}),
          };
        } catch (err) {
          this.error.set(toErrorKey('codex-landing', `news ${category}`, err));
          return { category, count: 0, entries: [], announced: 0 };
        }
      }),
    );
    return { patch: patch && patchLabel(patch), categories };
  }

  /**
   * New and updated entries of the patches before `patch`, newest patch first (#318), from
   * the ingest-time record; only names the category's pool holds (the right category, a
   * page to open) and none the current patch lists already. Best-effort: `[]` on failure.
   */
  private async earlierEntries(
    category: LandingCategory,
    rows: readonly CodexListRow[],
    patch: string | null,
    taken: ReadonlySet<string>,
  ): Promise<LandingCodexEntry[]> {
    if (!patch) return [];
    const history = await this.diff.patchHistoryMemo(KIND_OF[category]).catch(() => []);
    const byId = new Map(rows.map((r) => [r.classNameSlug, r]));
    const seen = new Set(taken);
    const out: LandingCodexEntry[] = [];
    for (const g of history) {
      if (comparePatchVersion(g.patch, patch) >= 0) continue;
      const pick = (ids: readonly string[], isNew: boolean) => {
        for (const id of ids) {
          const r = byId.get(id);
          if (!r || seen.has(id) || out.length >= EARLIER_ENTRIES) continue;
          seen.add(id);
          out.push({
            id,
            name: entryName(r),
            route: ['/codex', KIND_OF[category], id],
            announced: false,
            patch: earlierLabel(g.patch, patch),
            ...(!isNew ? { updated: true } : category === 'ship' && isEditionRecord(r) ? { edition: true } : { isNew: true }),
          });
        }
      };
      pick(g.added, true);
      pick(g.changed, false);
    }
    return out;
  }

  private async rsiShipImage(name: string): Promise<string | null> {
    try {
      await this.upcoming.ensureLoaded();
    } catch {
      return null; // a dead RSI proxy must not break the landing
    }
    const art = this.upcoming.feed()?.gameShipArt?.[normalizeShipName(name)];
    return art?.thumbnails?.[0] ?? null;
  }

  // ── paints ─────────────────────────────────────────────────────────────────

  /**
   * Paints of an item that HAVE an RSI image, newest first. Only ships have
   * paints; any other kind resolves `[]`. `isNew` = younger than {@link NEW_PAINT_DAYS}.
   */
  async paintsFor(className: string, shipName?: string): Promise<LandingPaint[]> {
    try {
      const norm = shipName ? normalizeShipName(shipName) : '';
      const filter = norm ? `class_name.eq.${className},ship_norm.eq.${norm}` : `class_name.eq.${className}`;
      const { data, error } = await this.sb.client
        .from('rsi_ship_paints')
        .select('rsi_id, name, image_url, rsi_url, released_at, first_seen_at')
        .or(filter)
        .limit(500);
      if (error) throw error;
      const now = Date.now();
      return sortPaints(
        ((data ?? []) as Record<string, string | null>[])
          .filter((r) => !!r['image_url'])
          .map((r) => {
            const recencyAt = paintRecency(r['released_at'], r['first_seen_at'] as string);
            return {
              id: r['rsi_id'] as string,
              name: r['name'] as string,
              imageUrl: r['image_url'] as string,
              rsiUrl: r['rsi_url'],
              recencyAt,
              isNew: isNewPaint(recencyAt, now),
            };
          }),
      );
    } catch (err) {
      this.error.set(toErrorKey('codex-landing', 'paints', err));
      return [];
    }
  }

  // ── patch summary + unread ─────────────────────────────────────────────────

  /**
   * Loads the KI summary of the current LIVE build into {@link patchSummary}
   * (language-aware, re-read after a language switch by calling again). No
   * summary or any failure leaves it `null` — the News button then stays hidden.
   */
  async loadPatchSummary(): Promise<PatchSummaryView | null> {
    try {
      const build = (await this.codex.loadCurrentBuild()) ?? null;
      if (!build) {
        this._summary.set(null);
        return null;
      }
      const { data, error } = await this.sb.client
        .from('codex_builds')
        .select('patch_summary')
        .eq('id', build.id)
        .maybeSingle();
      if (error) throw error;
      const raw = (data as { patch_summary?: { de?: unknown; en?: unknown; generated_at?: string } | null } | null)?.patch_summary;
      const lang = toLang(this.translate.getCurrentLang() || this.translate.getFallbackLang());
      const list = (raw?.[lang] ?? raw?.en ?? raw?.de) as unknown;
      const lines = Array.isArray(list) ? list.filter((l): l is string => typeof l === 'string' && !!l.trim()).slice(0, 3) : [];
      if (lines.length === 0) {
        this._summary.set(null);
        return null;
      }
      const thread = pickPatchThread(this.news.patchLines(), build.patchVersion);
      const view: PatchSummaryView = {
        patchVersion: build.patchVersion,
        lines,
        generatedAt: raw?.generated_at ?? null,
        patchNotesUrl: thread?.url ?? RSI_PATCH_NOTES_OVERVIEW_URL,
        patchNotesIsThread: thread?.exact ?? false,
      };
      this._summary.set(view);
      return view;
    } catch (err) {
      logWarn('codex-landing', 'patch summary unavailable', err);
      this.error.set(toErrorKey('codex-landing', 'patch summary', err));
      this._summary.set(null);
      return null;
    }
  }

  /** Marks the current patch's News as seen (account-wide, all devices). No-op signed out or without a summary. */
  markNewsSeen(): void {
    const s = this._summary();
    if (s) this.prefs.set(NEWS_SEEN_PREF_KEY, s.patchVersion);
  }
}
