import { toErrorKey } from '../core/describe-error';
import { readAll } from '../core/read-all';
import { AnalyticsService } from '../core/analytics.service';
import { logWarn } from '../core/log';
import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { environment } from '../../environments/environment';
import { cleanLocaleValue, isCatalogStale, comparePatchVersion } from './codex-format';
import {
  PolyHitKind,
  PolySearchHit,
  UPCOMING_HIT_KIND,
  dedupePolyHits,
  rankPolyHits,
  toPolyHit,
  toUpcomingHit,
} from './codex-poly-search';

/** One Codex search: the ranked hits plus how many records each kind matched in total. */
/** Counts the chunks of a batched read that failed — a caller that must not
 * act on a partial answer (the rank cohort and its cache) passes one in. */
export interface FetchReport {
  failed: number;
}

export interface PolySearchResult {
  hits: PolySearchHit[];
  /** Per-kind match count (server count; the announced feed counts its own). */
  totals: Partial<Record<PolyHitKind, number>>;
  /**
   * Per kind: distinct cards among the rows read — what the dedupe leaves of
   * them (four "Cutlass Black Ship Armor" records are one card). Absent for a
   * kind that was not deduped.
   */
  distinct?: Partial<Record<PolyHitKind, number>>;
  /** Per kind: how many rows were read before the dedupe (at most the over-fetch). */
  read?: Partial<Record<PolyHitKind, number>>;
  /**
   * Kinds whose read failed while others answered — the search is partial and
   * says so. Absent or empty when every source answered. When EVERY source
   * fails, `searchAll` rejects instead: that is an error, not "no results".
   */
  failed?: PolyHitKind[];
  /** The first failure of a partial search, for the translated note (never rendered raw). */
  failure?: unknown;
  /**
   * Per attribute value: how many of the rows read carry it (size 0-10, grade A-D).
   * Fills the chip menus ("S3 (12)"); a floor, since only the over-fetch is read.
   */
  facets?: { size: Record<string, number>; grade: Record<string, number> };
}

/** Attribute filters a search can hand to the server (chips parsed from the text). */
export interface SearchAllFilters {
  size?: number;
  grade?: string;
}
import { ilikeTokenGroups, ilikeTokenPatterns, normalizeSearch, searchMatcher, searchTokens } from './codex-search';
import { UpcomingShipsService } from './upcoming-ships.service';
import { CodexLocaleShards } from './codex-locale-shards';
import { CodexListSnapshots, NamesDe } from './codex-list-snapshots';
import { CodexSilhouetteShards, SilhouetteShardAnswer } from './codex-silhouette-shards';
import {
  ByClassName,
  CARD_PAYLOAD_KEYS,
  INTERNAL_ITEM_ATTACH_TYPES,
  OPTIONAL_CARD_PAYLOAD_KEYS,
  ListSnapshot,
  ListSnapshotName,
  NON_SHIP_VEHICLE_PREFIXES,
  SearchMode,
  countFromSnapshot,
  distinctColumn,
  germanListFromSnapshot,
  isWholeTable,
  itemRankRowsFromSnapshot,
  jsonTextOf,
  listFromSnapshot,
  matchRows,
  missileRowsFromSnapshot,
  payloadKeysOf,
  prefixRowsFromSnapshot,
  recordsByClassName,
  sliceNameFor,
  snapshotNameFor,
} from './codex-list-engine';

export { CARD_PAYLOAD_KEYS, INTERNAL_ITEM_ATTACH_TYPES };
import { ShipStatDelta, computeShipRowDeltas } from './codex-build-diff';
import { PatchTimelineEntry, buildPatchTimeline } from './codex-patch-timeline';
import { skinQueryPrefix } from './codex-skin-group';
import { editionQueryPrefix } from './codex-edition-group';
import { WeaponFacetRow } from './codex-weapon-taxonomy';
import {
  CODEX_ENTITY_TABLES,
  BlueprintIngredientPayload,
  CodexAmmunitionRow,
  CodexBuild,
  CodexBlueprintIngredient,
  CodexComponentRow,
  CodexEntityString,
  CodexKeybind,
  CodexItemPort,
  CodexItemRow,
  CodexManufacturerRow,
  CodexShipRow,
  CodexWeaponRow,
  Lang,
  LoadoutEntry,
  LocalizedText,
  ShipPayload,
} from './codex.types';
import { ammoClassNameFor } from './codex-equipped-stats';
import { withItemIngredients } from './codex-crafting';
import { defaultRankSheet, stockOccupants } from './codex-stock-sheet';
import { stockLoadoutClassNames } from './stock-loadout';
import { RankParts, SnapshotCut } from './codex-rank-parts';
import type { KpiShipInput } from './codex-loadout-stats';
import { SummaryOccupant } from './ship-summary-panels';
import { HoloSilhouette, parseHoloSilhouette, SilhouetteKind } from './holo-silhouette';
import { MissileRecord, missileRecordOf } from './codex-missile';
import { ItemRankKind, ItemRankRecord, itemRankRecordOf } from './codex-item-rank';
import { USABLE_ITEM_ATTACH_TYPES, isUsableAttachType } from './codex-area-taxonomy';
import { CodexPrefsService } from './codex-prefs.service';
import { DIFF_LOOKBACK, diffPair } from './codex-diff-pair';
import {
  cohortCacheKey,
  readCohortCache,
  resolveCareerLabel,
  writeCohortCache,
  type RankScope,
  type RankShipInput,
} from './codex-rank';

// The entity kinds the Codex catalog browses. `manufacturer` and `ammunition`
// are first-class kinds in the UI even though the EntityKind union (in
// codex.types) only covers ship/weapon/component/item.
export type CodexKind =
  | 'ship'
  | 'weapon'
  | 'component'
  | 'item'
  | 'ammunition'
  | 'manufacturer'
  | 'blueprint';

/** How long a prefetched detail read stays usable for the page (see CodexService.prefetchDetail). */
export const DETAIL_WARM_TTL_MS = 30_000;

export const CODEX_KINDS: readonly CodexKind[] = [
  'ship',
  'weapon',
  'component',
  'item',
  'ammunition',
  'manufacturer',
  'blueprint',
] as const;

// One generic list row — the columns common enough to render a browse card.
// `payload` carries the heterogeneous per-kind JSON (typed in codex.types).
export interface CodexListRow {
  classNameSlug: string;
  /** Game GUID (ship rows) — matches the ship in the UEX price table. */
  guid?: string | null;
  nameLocalized: string | null;
  manufacturerCode: string | null;
  // promoted facet columns (present depending on kind)
  size: number | null;
  grade: string | null;
  role: string | null;
  crewSize: number | null;
  weaponClass: string | null;
  componentKind: string | null;
  subType: string | null;
  attachType: string | null;
  speed: number | null;
  isVariant: boolean;
  payload: unknown;
  // blueprint-specific (null for all other kinds)
  blueprintCategory: string | null;
  blueprintTier: number | null;
  craftTimeSec: number | null;
}

export interface CodexListResult {
  rows: CodexListRow[];
  count: number;
}

/**
 * Server-side facet values for one kind's browse dropdowns — the complete set
 * of values under the default browse filters, not just what the loaded pages
 * happen to carry. See `codex_facet_values` (migration
 * 20260926120000_codex_facet_values.sql). A kind without a given facet (e.g.
 * `componentKinds` outside `component`) simply comes back empty.
 */
export interface CodexFacetValues {
  manufacturers: { code: string; name: LocalizedText | null }[];
  sizes: number[];
  grades: string[];
  componentKinds: string[];
}

/**
 * One on-foot armour item's cohort rating, as returned by `codex_armor_rating`
 * (migration 20260926140000_codex_armor_rating.sql) — see `set-rating.ts` for
 * the pure domain logic (`rankSet`/`lensValueFor`) this data feeds.
 */
/**
 * What `armorRating` answers. `rows: null` is "no rating for this build" (no
 * LIVE row, an empty RPC answer) — retrying does not help there. `failed` is a
 * read that went wrong (RPC error, timeout, network) — the card offers a retry.
 */
export type ArmorRatingResult = { rows: ArmorRatingRow[] | null } | { failed: true; error: unknown };

export interface ArmorRatingRow {
  className: string;
  slot: 'helmet' | 'core' | 'arms' | 'legs' | 'undersuit' | 'backpack';
  itemType: string | null;
  values: {
    damageReduction: number | null;
    tempMin: number | null;
    tempMax: number | null;
    radCapacity: number | null;
    radRate: number | null;
    gForce: number | null;
    mass: number | null;
    carryMicroScu: number | null;
  };
  pct: {
    protection: number | null;
    mobility: number | null;
    gForce: number | null;
    heat: number | null;
    cold: number | null;
    radiation: number | null;
    scrub: number | null;
    carry: number | null;
  };
}

export interface CodexListFilters {
  /**
   * Which part of the payload the rows carry (see {@link ListPayload}). Default
   * `'card'`: name, preview image and manufacturer, all a list row renders.
   */
  payload?: ListPayload;
  search?: string;
  manufacturer?: string;
  size?: number;
  grade?: string;
  componentKind?: string;
  weaponClass?: string;
  // sub_type facet — shared column across weapon/component/item (e.g. FPS
  // weapon sub_type Rifle/Pistol/…, armor item sub_type Helmet/Undersuit/…).
  subType?: string;
  // sub_type set / complement — the weapon browse taxonomy's FPS sub-categories
  // ('Small'/'Medium'/… → sidearms/primaries/…). The `NotIn` variant also keeps
  // rows whose sub_type is NULL, so it is a true "everything else" bucket.
  subTypeIn?: string[];
  subTypeNotIn?: string[];
  // attach_type facet — used to scope `item` rows to a single category / slot
  // (e.g. a specific personal-armor slot 'Char_Armor_Helmet').
  attachType?: string;
  // attach_type set — scope `item` rows to several categories at once, e.g. all
  // personal-armor slots (Char_Armor_Helmet/Torso/Arms/Legs/Undersuit/Backpack),
  // or the weapon taxonomy's ship sub-categories (WeaponGun/Turret/…).
  attachTypeIn?: string[];
  // attach_type complement — "everything else", NULLs included. See above.
  attachTypeNotIn?: string[];
  // include AI/template variants (default: buyable-only)
  includeVariants?: boolean;
  // blueprint-only facet — raw CIG bucket from codex_blueprints.category
  // (e.g. 'FPSArmours', 'VehicleComponentS1'). Ignored for other kinds.
  category?: string;
  // blueprint-only facet — several categories at once (the "Zu Fuß"/"Fahrzeug"
  // group sub-filter). Intersects with `category` when both are set — the
  // single-category select stays authoritative for its own value, this only
  // widens/narrows the group around it. Ignored for other kinds.
  blueprintCategoryIn?: string[];
  // Restrict to these class names (the search CTAs "Passende Schiffe" ?fits= /
  // "Passende Waffen" ?ammo= resolve their reverse lookup into this list).
  classNameIn?: string[];
  // class_name regex (PostgREST `match`) / its complement — the ammunition
  // split into on-foot and vehicle rounds (codex-area-taxonomy).
  classNameMatch?: string;
  classNameNotMatch?: string;
  // ship-only facet — payload `career` keys (the RSI role filter, see
  // codex-ship-filters.ts). Ignored for other kinds.
  careerIn?: string[];
  // ship-only facet — inclusive crew range (the crew band filter). Ignored for other kinds.
  crewMin?: number;
  crewMax?: number;
  limit?: number;
  offset?: number;
}

/** A mountable piece as the fit check needs it ({@link CodexService.fitIdentity}). */
export interface FitIdentity {
  kind: 'weapon' | 'component' | 'item';
  attachType: string | null;
  size: number | null;
  name: string | null;
}

export interface BlueprintListFilters {
  search?: string;
  category?: string;
  limit?: number;
  offset?: number;
}

export interface BlueprintListResult {
  rows: CodexListRow[];
  count: number;
}

export interface BlueprintDetail {
  classNameSlug: string;
  row: Record<string, unknown>;
  ingredients: CodexBlueprintIngredient[];
}

/** Shape returned by blueprintsUsingIngredient — slim list rows. */
export interface BlueprintRef {
  classNameSlug: string;
  nameLocalized: string | null;
  tier: number | null;
  craftTimeSec: number | null;
}

export interface CodexDetail {
  classNameSlug: string;
  kind: CodexKind;
  row: Record<string, unknown>;
  payload: unknown;
  ports: CodexItemPort[];
  strings: CodexEntityString[];
}

// A class name resolved to its kind + display fields (for loadout rendering).
export interface ResolvedEntity {
  kind: CodexKind;
  className: string;
  nameLocalized: string | null;
  // Localized name straight from the payload (`payload->name`) — follows the
  // UI language via pickLocalized; null when the table has no payload column
  // in this select or the field is absent. Optional so existing callers that
  // only read nameLocalized are unaffected.
  name?: LocalizedText | null;
  manufacturerCode: string | null;
  size: number | null;
  grade: string | null;
  /** Ships only: the game's entity GUID, what UEX knows a ship by even when it writes the name differently. */
  guid?: string;
}

// One item that fits a given hardpoint (returned by the codex_compatible_items
// RPC). `kind` is always a mountable kind (weapon/component/item).
export interface CompatibleItem {
  kind: CodexKind;
  classNameSlug: string;
  nameLocalized: string | null;
  manufacturerCode: string | null;
  size: number | null;
  subType: string | null;
  grade: string | null;
}

// The accepted-types + size-range shape the compatibility RPC needs.
export interface PortQuery {
  types: string[];
  minSize: number | null;
  maxSize: number | null;
}

/** Kinds with a `size` / `grade` column (LIST_SELECT). */
const SIZE_KINDS: ReadonlySet<CodexKind> = new Set<CodexKind>(['weapon', 'component', 'item', 'ammunition']);
const GRADE_KINDS: ReadonlySet<CodexKind> = new Set<CodexKind>(['weapon', 'component', 'item']);

const PAGE_SIZE = 60;
/** Class names per request of {@link CodexService.blueprintsUsingIngredient}. */
const BLUEPRINT_REF_CHUNK = 150;
const SEARCH_LIMIT = 60;

/**
 * Payload keys the "Einordnung" rank cohort reads from every ship row
 * (`getRankCohort`: career, stock loadout, and the KPI sheet's ship input).
 * Everything else (hardpoint transforms, decks, item ports, skins,
 * description) is ~70 % of the row and never read there.
 */
const RANK_PAYLOAD_KEYS: readonly string[] = ['career', 'defaultLoadout', 'flight', 'hull', 'armorHp', 'cargoScu', 'stats', 'fuel'];

/**
 * Ship-table records that are no ship a player can own or fly: salvage wrecks
 * (`SalvageableDebris*`, named after the hull they came from — a second "Aegis
 * Avenger Titan" card), orbital sentry turrets and comm probes. The extractor
 * files them as vehicles without the variant flag, so the default browse drops
 * them by class name; "include variants" still lists them. 16 records in the
 * 4.10 LIVE build (audit 2026-09-25). The list lives in codex-list-engine.ts
 * (NON_SHIP_VEHICLE_PREFIXES), shared with the snapshot reads.
 */

/** Guard for listFpsCatalog's paging loop — ~5× today's largest on-foot category. */
const FPS_CATALOG_HARD_CAP = 12000;
/** Search-count cache bound: a session types a few dozen terms, not thousands. */
/** How many rows per kind `searchAll` reads before ranking and truncating. */
const SEARCH_OVERFETCH = 4;
/** The announced-ship feed is local (~60 ships): read every match to count them. */
const UPCOMING_SEARCH_ALL = 500;
const SEARCH_COUNT_CACHE_MAX = 200;
/**
 * Most class names the German-name fallback of `listByKind` asks for — they
 * travel as one `class_name=in.(…)` URL parameter (~50 chars each).
 */
const GERMAN_SEARCH_MAX_IDS = 100;
// Ceiling for the livery-/edition-sibling reads. The largest family in build
// 4.9.0 is the LH86 pistol at 14 records (ships top out at the Cutlass Black's
// seven); the prefix also catches unrelated neighbours, so this sits well above
// the real group size and only guards a pathological prefix from pulling a
// whole table into the detail view.
const SKIN_SIBLING_LIMIT = 200;

// How far back the patch switch can reach. ingest-catalog never prunes builds,
// so this is a window, not the whole history: the switch pages through it five
// at a time and nobody scrolls past a couple of patches in practice.
const PATCH_TIMELINE_LIMIT = 40;

// Facet scan for blueprint categories: PostgREST caps a response at 1000 rows,
// so the column is paged. The cap bounds a pathological build (10k blueprints)
// instead of looping forever.
const CATEGORY_PAGE_SIZE = 1000;
const CATEGORY_MAX_PAGES = 10;

// Keybinds hit the same 1000-row cap: a build's default profile is already
// ~1.1k actions, so an unpaged select silently drops the tail (it comes back
// short, not as an error). The cap bounds a pathological profile (10k actions)
// instead of looping forever.
const KEYBIND_PAGE_SIZE = 1000;
const KEYBIND_MAX_PAGES = 10;

// Locale lookups filter with PostgREST's `key=in.(…)`, which rides in the URL.
// The Supabase edge answers a bare `400 Bad Request` — no PostgREST error body —
// once the request line passes ~25 300 characters (measured 2026-07-30 against
// the live project: 819 keybind keys = 25 264 chars → 200, 820 = 25 303 → 400).
// 7 000 encoded characters per batch keeps a whole request below the 8 000-char
// mark postgrest-js itself flags as "may exceed server limits", with ~3.5x
// headroom to the real ceiling. Anything but /codex/keybinds fits in one batch.
const LOCALE_KEY_URL_BUDGET = 7000;
// A batch must also stay under PostgREST's 1000-row response cap: keys short
// enough to pack >1000 into one budget would come back silently truncated
// rather than erroring.
const LOCALE_KEY_BATCH_MAX = 500;

/** Split an array into fixed-size slices (last slice may be shorter). */
function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * How many chunked payload reads one tab keeps in flight at a time.
 *
 * The whole-fleet rank cohort resolves ~5 000 class names: three tables × ~25
 * chunks, ~75 payload-heavy queries. Fired all at once, one cold tab (no
 * cohort cache yet — first visit per build, a private window) held PostgREST's
 * entire connection pool (~10 on this project) for seconds, and four of them
 * for over ten: every other request queued behind them server-side — measured
 * 2026-10-08, a `profiles` primary-key read at 7–11 s of origin time. That
 * read is what `approvedGuard` waits on for at most 5 s, so a fresh page load
 * next to a cold cohort landed on /unavailable. A small window keeps the
 * cohort's total time about the same (the pool capped it anyway) while a
 * light read never waits behind more than a handful of queries.
 */
export const PAYLOAD_READS_IN_FLIGHT = 3;

/** Headline numbers of one ship component ({@link CodexService.getComponentKeyStats}); null = not that kind of part. */
export interface ComponentKeyStats {
  shield: number | null;
  /** Quantum drive speed in m/s. */
  quantum: number | null;
  power: number | null;
  cooling: number | null;
}

/**
 * Run `task` over `items` with at most `limit` of them in flight, in order of
 * `items`. Resolves when all have settled; `task` handles its own failures.
 */
export async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
}

/**
 * Split locale keys into batches whose encoded `in.(…)` list fits the URL
 * budget. Cost per key is its percent-encoded length plus the `%2C` separator.
 */
function batchLocaleKeys(keys: string[]): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let length = 0;
  for (const key of keys) {
    const cost = encodeURIComponent(key).length + 3;
    if (current.length && (length + cost > LOCALE_KEY_URL_BUDGET || current.length >= LOCALE_KEY_BATCH_MAX)) {
      batches.push(current);
      current = [];
      length = 0;
    }
    current.push(key);
    length += cost;
  }
  if (current.length) batches.push(current);
  return batches;
}

// Columns selected per kind for the list view. Keep payload last.
const LIST_SELECT: Record<CodexKind, string> = {
  ship: 'class_name, guid, name_localized, manufacturer_code, role, crew_size, is_variant, payload',
  // `attach_type` rides along for weapons because it is the field the ship-side
  // browse taxonomy cuts its sub-categories from (codex-weapon-taxonomy).
  weapon:
    'class_name, name_localized, manufacturer_code, weapon_class, attach_type, sub_type, size, grade, is_variant, payload',
  component:
    'class_name, name_localized, manufacturer_code, kind, attach_type, sub_type, size, grade, is_variant, payload',
  item: 'class_name, name_localized, manufacturer_code, attach_type, sub_type, size, grade, is_variant, payload',
  ammunition: 'class_name, name_localized, speed, lifetime, size, payload',
  manufacturer: 'class_name, name_localized, manufacturer_code, payload',
  blueprint: 'class_name, name_localized, category, tier, craft_time_seconds, dismantle_time_seconds, payload',
};

/**
 * How much of the heterogeneous `payload` JSON a list read brings along. The
 * full payload is up to ~55 kB per ship row (hardpoint transforms, decks, item
 * ports) while a list card shows three small fields: egress, not rendering, was
 * the cost (Supabase Free at 93 % of 5 GB, 2026-11-05).
 *
 * - `'full'`  the whole payload (old behaviour);
 * - `'card'`  name, previewImage, manufacturer (what browse/search/hangar cards read);
 * - `'none'`  `payload` is `{}` (rows read for identity only);
 * - an array  exactly these top-level payload keys, picked server-side with
 *   PostgREST JSON paths (`payload->key`); rows carry only those keys.
 *
 * A key absent from a payload is left out of the row's `payload` (the same as
 * reading it from the full payload).
 */
export type ListPayload = 'full' | 'card' | 'none' | readonly string[];

// CARD_PAYLOAD_KEYS (what a list card reads) lives in codex-list-engine.ts and is re-exported above.

const PAYLOAD_ALIAS = 'p_';

/** Kinds whose rows can carry `renderImage` (#402): the item-like tables. */
const RENDER_IMAGE_KINDS: ReadonlySet<CodexKind> = new Set<CodexKind>(['weapon', 'component', 'item']);

/** The select string of one kind's list read with the requested payload slice. */
export function listSelect(kind: CodexKind, payload: ListPayload = 'card'): string {
  const full = LIST_SELECT[kind];
  if (payload === 'full') return full;
  const columns = full.replace(/,\s*payload$/, '');
  const keys =
    payload === 'card'
      ? [...CARD_PAYLOAD_KEYS, ...(RENDER_IMAGE_KINDS.has(kind) ? OPTIONAL_CARD_PAYLOAD_KEYS : [])]
      : payload === 'none'
        ? []
        : payload;
  return [columns, ...keys.map((k) => `${PAYLOAD_ALIAS}${k}:payload->${k}`)].join(', ');
}

/**
 * Upper bound on the paged facet read in {@link CodexService.weaponFacets}.
 * The biggest build ever ingested held ~1.3k weapons; this only exists so a
 * pathological build can never turn the loop into an endless request storm.
 */
const WEAPON_FACET_HARD_CAP = 20000;

/** What the rank cohort scores the stock loadouts over: the parts by class name and the ammunition they fire. */
interface CohortParts {
  payloads: Map<string, { kind: CodexKind; payload: unknown }>;
  ammo: Map<string, unknown>;
}

/** Main-thread time one cohort step may take before it hands the event loop back. */
const COHORT_SLICE_MS = 6;

/** Hand the event loop back so layout, paint and input can run. `setTimeout`
 * (not a microtask) is deliberate — a resolved promise would re-enter before
 * the browser gets to render. */
/** Least time between two LIVE-build re-checks (tab focus is frequent). */
export const REVALIDATE_MIN_GAP_MS = 5 * 60 * 1000;
/** Re-check cadence for a tab that simply stays open and visible. */
const REVALIDATE_INTERVAL_MS = 30 * 60 * 1000;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

@Injectable({ providedIn: 'root' })
export class CodexService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly localeShards = inject(CodexLocaleShards);
  /** Catalog lists as files per build (R2); every read falls back to the database on `null`. */
  private readonly listSnapshots = inject(CodexListSnapshots);
  /** Silhouettes as shard files per build (R2); every read falls back to the database on `null` / `open`. */
  private readonly silhouetteShards = inject(CodexSilhouetteShards);
  /** Snapshot reads whose answer threw once already (logged once each). */
  private readonly snapshotFailures = new Set<string>();
  /**
   * The RSI announcement feed, read-only from here. Injected purely so
   * {@link searchAll} can cover ships that exist on a concept page but not in
   * any build; it holds no reference back to this service, so there is no cycle.
   */
  private readonly upcoming = inject(UpcomingShipsService);
  private readonly prefs = inject(CodexPrefsService);
  private readonly analytics = inject(AnalyticsService);
  private readonly zone = inject(NgZone);

  /** Memoized {@link weaponFacets} read, invalidated by a change of build. */
  private weaponFacetCache: { buildId: string; rows: WeaponFacetRow[] } | null = null;
  /** Whole on-foot catalogs, per build + category + variant switch — see listFpsCatalog. */
  private fpsCatalogCache = new Map<string, Promise<CodexListRow[]>>();
  /** `countSearchMatches` answers per build + term + kind (in flight or done), oldest dropped first. */
  private readonly searchCountCache = new Map<string, Promise<number | null>>();
  /** Set once `codex_search`/`codex_search_suggest` answered "function not found" — the migration is not live yet. */
  private searchRpcMissing = false;
  /** `countItemsByAttachType` answers for the current build. */
  private attachTypeCounts: { buildId: string; counts: Map<string, number> } | null = null;
  /** `facetValues` answers, per build + kind (in flight or done) — see facetValues. */
  private readonly facetValuesCache = new Map<string, Promise<CodexFacetValues | null>>();
  /** `armorRating` answers, per build + class-name set (in flight or done) — see armorRating. */
  private readonly armorRatingCache = new Map<string, Promise<ArmorRatingResult>>();

  /**
   * The build every codex query reads from — the LIVE one by default, or the
   * older patch the reader picked in the landing's patch switch (463872dd).
   */
  readonly build = signal<CodexBuild | null>(null);
  /**
   * The `is_current` LIVE build, kept separately from {@link build} so that
   * viewing an older patch never rewrites what "live" means (the staleness nag
   * and the patch switch both need the real one).
   */
  readonly liveBuild = signal<CodexBuild | null>(null);
  /** When this browser last asked which build is the current one (ISO): the age of everything read from the game files. */
  readonly buildCheckedAt = signal<string | null>(null);
  readonly buildLoading = signal(false);
  /** i18n key of the last failed build lookup (error flag only; never raw text). */
  readonly buildError = signal<string | null>(null);
  /** The original failure behind `buildError` — `buildOrThrow` rethrows it so readers can classify it. */
  private buildFailure: unknown = null;

  /**
   * Bumped when the SERVICE moved the reader to another build (a new LIVE
   * build replaced the one on screen); readers reload on it.
   */
  readonly buildRefresh = signal(0);
  /** Patch version of a LIVE build the reader was just moved to — a one-off notice; null when none. */
  readonly liveMovedNotice = signal<string | null>(null);
  private lastRevalidation = 0;
  private revalidationArmed = false;

  /**
   * Newest LIVE patch version anyone has uploaded (from the viewer-safe
   * `p4k_bundles_public_stats` view), or null if unknown. Compared against the
   * current build's patch to detect a stale catalog.
   */
  readonly latestLivePatch = signal<string | null>(null);

  /**
   * True when a newer LIVE patch has been uploaded than the one the current
   * codex build reflects — i.e. the catalog needs a fresh data upload. Drives
   * the provenance-banner "new server version" hint. Fails closed (never nags
   * when either version is unknown).
   */
  readonly stale = computed(() =>
    isCatalogStale(this.latestLivePatch(), (this.liveBuild() ?? this.build())?.patchVersion),
  );

  /**
   * True while the reader is looking at an older patch than the live one. Not a
   * problem state — just a fact the UI has to say out loud, because every count
   * on the page then describes that patch instead of the current one.
   */
  readonly viewingPastPatch = computed(() => {
    const live = this.liveBuild();
    const active = this.build();
    return !!live && !!active && live.id !== active.id;
  });

  /**
   * Selectable patch history for the landing's patch switch. Empty until the
   * switch is opened for the first time — a resting control must cost the page
   * nothing.
   */
  readonly patchTimeline = signal<readonly PatchTimelineEntry[]>([]);
  /** i18n key of the last failed timeline read (never raw text); null when fine. */
  readonly patchTimelineError = signal<string | null>(null);

  // Compare tray: pinned `${kind}:${className}` keys (max 4).
  private readonly _compare = signal<string[]>([]);
  readonly compareKeys = this._compare.asReadonly();
  readonly compareCount = computed(() => this._compare().length);
  static readonly COMPARE_MAX = 4;

  // Like-for-like guard feedback: set when a pin was refused because the tray
  // already holds a different kind (ship vs quantum-drive columns would be
  // meaningless). Cleared on the next successful pin / clear. Transient UI hint.
  private readonly _compareRejected = signal<CodexKind | null>(null);
  readonly compareRejectedKind = this._compareRejected.asReadonly();

  private buildPromise: Promise<CodexBuild | null> | null = null;
  private timelinePromise: Promise<readonly PatchTimelineEntry[]> | null = null;

  /** Loads (and caches) the current LIVE build. Idempotent across callers. */
  async loadCurrentBuild(): Promise<CodexBuild | null> {
    if (this.build()) return this.build();
    if (this.buildPromise) return this.buildPromise;
    const attempt = this.fetchCurrentBuild();
    this.buildPromise = attempt;
    // Don't memoise a failure: the next caller (a retry button) reads again.
    // Cleared here, after the promise is stored, so a failure that happens
    // before fetchCurrentBuild's first await is not cached either.
    void attempt.then((build) => {
      if (!build && this.buildError() && this.buildPromise === attempt) this.buildPromise = null;
    });
    return attempt;
  }

  /**
   * The current build for a READER whose "no build" and "build lookup failed"
   * must not look the same. `loadCurrentBuild` answers null for both, and every
   * archive list then rendered "nothing here" after one failed lookup — until a
   * full reload (audit 2026-09-25). This throws on the failure instead, so the
   * reader's own error card (with its retry) appears; the retry reads again,
   * because a failed lookup is no longer cached.
   */
  private async buildOrThrow(): Promise<CodexBuild | null> {
    const build = await this.loadCurrentBuild();
    if (!build && this.buildError()) throw this.buildFailure ?? new Error('build lookup failed');
    return build;
  }

  private async fetchCurrentBuild(): Promise<CodexBuild | null> {
    this.buildLoading.set(true);
    this.buildError.set(null);
    this.buildFailure = null;
    try {
      const mapped = await this.readCurrentLiveBuild();
      if (!mapped) {
        this.build.set(null);
        return null;
      }
      this.build.set(mapped);
      this.liveBuild.set(mapped);
      // Fire-and-forget: freshness check must never block or fail the build load.
      void this.loadLatestLivePatch();
      this.armRevalidation();
      return mapped;
    } catch (err) {
      this.buildFailure = err;
      this.buildError.set(toErrorKey('codex', 'build', err));
      return null;
    } finally {
      this.buildLoading.set(false);
    }
  }

  /** The `is_current` LIVE row, or null when there is none. Throws on a failed read. */
  private async readCurrentLiveBuild(): Promise<CodexBuild | null> {
    const { data, error } = await this.sb.client
      .from('codex_builds')
      .select(
        'id, channel, patch_version, build_number, schema_version, quality_score, tool_version, entity_counts, is_current, extracted_at',
      )
      .eq('channel', 'LIVE')
      .eq('is_current', true)
      .maybeSingle();
    if (error) throw error;
    this.buildCheckedAt.set(new Date().toISOString());
    return data ? mapBuild(data) : null;
  }

  /**
   * Re-reads the LIVE build, so a tab left open for hours notices a new one
   * (audit AUD-042). Throttled to once per {@link REVALIDATE_MIN_GAP_MS}.
   *
   * - A reader on live is moved to the new build: the lists reload
   *   ({@link buildRefresh}) and the patch line says so once
   *   ({@link liveMovedNotice}).
   * - A reader who deliberately reads an older patch stays there —
   *   `viewingPastPatch()` is now true and the equip lock applies — unless that
   *   build was deleted; then they land on the new live build.
   *
   * Best-effort: a failed read is logged, never written to `buildError`.
   */
  async revalidateLiveBuild(): Promise<void> {
    const live = this.liveBuild();
    if (!live) return;
    const now = Date.now();
    if (now - this.lastRevalidation < REVALIDATE_MIN_GAP_MS) return;
    this.lastRevalidation = now;
    let fresh: CodexBuild | null;
    try {
      fresh = await this.readCurrentLiveBuild();
    } catch (e) {
      logWarn('codex', 'live build revalidation failed', e);
      return;
    }
    if (!fresh || fresh.id === live.id) return;
    const active = this.build();
    const wasOnLive = active?.id === live.id;
    this.liveBuild.set(fresh);
    if (wasOnLive || !active) {
      this.movedToLive(fresh);
    } else if (!(await this.buildStillExists(active.id))) {
      this.movedToLive(fresh);
    }
    void this.loadLatestLivePatch();
  }

  private movedToLive(fresh: CodexBuild): void {
    this.selectBuild(null);
    this.liveMovedNotice.set(fresh.patchVersion);
    this.buildRefresh.update((n) => n + 1);
  }

  /** Whether an older build the reader picked is still there. A failed read answers true (stay put). */
  private async buildStillExists(id: string): Promise<boolean> {
    try {
      const { data, error } = await this.sb.client.from('codex_builds').select('id').eq('id', id).maybeSingle();
      if (error) throw error;
      return !!data;
    } catch (e) {
      logWarn('codex', 'past build check failed', e);
      return true;
    }
  }

  /**
   * Arms the LIVE-build re-check once, in the browser only: on every return to
   * the tab (visibilitychange → visible) and every 30 min while it stays open.
   * The service is root-scoped and lives as long as the page, so neither the
   * listener nor the interval is ever removed.
   */
  private armRevalidation(): void {
    if (this.revalidationArmed || typeof document === 'undefined') return;
    this.revalidationArmed = true;
    this.lastRevalidation = Date.now();
    const run = () => this.zone.run(() => void this.revalidateLiveBuild());
    this.zone.runOutsideAngular(() => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') run();
      });
      setInterval(run, REVALIDATE_INTERVAL_MS);
    });
  }

  /**
   * Load the newest uploaded LIVE patch from the viewer-safe public-stats view
   * and store it. Picks the max by tolerant patch comparison (lexical order is
   * wrong: "4.8.0" vs "4.10.0"). Best-effort: any failure leaves it null, which
   * simply means "no staleness nag" rather than surfacing an error.
   */
  private async loadLatestLivePatch(): Promise<void> {
    const uploaded = await this.uploadedLivePatches();
    const newest = uploaded.reduce((max, p) => (comparePatchVersion(p, max) > 0 ? p : max), '');
    if (newest) this.latestLivePatch.set(newest);
  }

  /**
   * Every LIVE patch anybody uploaded a bundle for, from the viewer-safe
   * public-stats view (one row per patch, so this stays a tiny request).
   * Best-effort: any failure yields an empty list.
   */
  private async uploadedLivePatches(): Promise<string[]> {
    try {
      const { data, error } = await this.sb.client
        .from('p4k_bundles_public_stats')
        .select('patch_version')
        .eq('channel', 'live');
      if (error || !data?.length) return [];
      return data
        .map((r) => r.patch_version as string | null)
        .filter((p): p is string => !!p);
    } catch {
      /* freshness is advisory — never surface an error for it */
      return [];
    }
  }

  /**
   * Patch history for the landing's patch switch: the recent LIVE catalog
   * builds merged with every uploaded patch, so the list can mark which patches
   * we actually hold data for (admin feedback 463872dd). Loaded once, on the
   * first open of the switch — never on page load. No new backend surface: both
   * sources are tables the app already reads.
   */
  async loadPatchTimeline(): Promise<readonly PatchTimelineEntry[]> {
    if (this.timelinePromise) return this.timelinePromise;
    const attempt = this.fetchPatchTimeline();
    this.timelinePromise = attempt;
    return attempt;
  }

  /**
   * Loads the timeline. A failed build read is NOT memoised and not shown as
   * "no other patches": `patchTimelineError` holds its key and the next open
   * of the switch (or its retry) reads again.
   */
  private async fetchPatchTimeline(): Promise<readonly PatchTimelineEntry[]> {
    this.patchTimelineError.set(null);
    try {
      const [builds, uploaded] = await Promise.all([
        this.recentLiveBuildsOrThrow(PATCH_TIMELINE_LIMIT),
        this.uploadedLivePatches(),
      ]);
      const entries = buildPatchTimeline(builds, uploaded);
      this.patchTimeline.set(entries);
      return entries;
    } catch (err) {
      this.timelinePromise = null;
      this.patchTimelineError.set(toErrorKey('codex', 'patch timeline', err));
      return this.patchTimeline();
    }
  }

  /**
   * Switch every following codex query to another uploaded build — `null` puts
   * the reader back on the live patch. Session-scoped on purpose: a reload
   * lands on live again, so nobody can get permanently stranded in an old
   * patch. Callers reload their own view afterwards; already-rendered data is
   * not retro-actively rewritten.
   *
   * @returns true when the active build actually changed.
   */
  selectBuild(build: CodexBuild | null): boolean {
    const target = build ?? this.liveBuild();
    if (!target || target.id === this.build()?.id) return false;
    this.build.set(target);
    // Keep the memoised loader in sync — `loadCurrentBuild` short-circuits on
    // the signal, but a caller holding the old promise must not resurrect it.
    this.buildPromise = Promise.resolve(target);
    this.blueprintCategoryCache = null;
    return true;
  }

  /**
   * Server-side filtered + paged list for one kind in the current build.
   * Fuzzy search runs over BOTH name_localized AND class_name (per the read
   * contract — trigram-backed `.or(ilike)`), so power users can search
   * `AEGS_*` classNames directly.
   */
  async listByKind(kind: CodexKind, filters: CodexListFilters = {}): Promise<CodexListResult> {
    const build = await this.buildOrThrow();
    if (!build) return { rows: [], count: 0 };

    // A term made only of characters the server cannot match (no ASCII letter
    // or digit: "ß", "рус") would otherwise run unfiltered over the whole kind.
    if (filters.search && ilikeTokenGroups(filters.search).length === 0 && searchMatcher(filters.search)) {
      return { rows: [], count: 0 };
    }
    const limit = filters.limit ?? PAGE_SIZE;
    const offset = filters.offset ?? 0;

    const result = (await this.snapshotList(kind, build.id, filters, limit, offset)) ??
      (await this.listByKindFromDb(kind, build.id, filters, limit, offset));

    // `name_localized` is English only. When the English/class-name search
    // finds nothing at all, ask the German names (codex_search RPC) — see
    // listByGermanName for why this is a fallback and not the primary path.
    if (filters.search && result.count === 0) {
      return (await this.listByGermanName(kind, build.id, filters, limit, offset)) ?? result;
    }
    return result;
  }

  /**
   * The snapshot file that answers a read of `kind` with this payload, or
   * `null` (no file can, not published, outage, still loading after the wait).
   * Never throws.
   */
  private async snapshotOf(buildId: string, kind: CodexKind, payload: ListPayload | undefined): Promise<ListSnapshot | null> {
    const name = snapshotNameFor(kind, payload);
    return name ? this.snapshotFile(buildId, name) : null;
  }

  /** One list file of the build by name, or `null` (not published, outage, still loading). Never throws. */
  private async snapshotFile(buildId: string, name: ListSnapshotName): Promise<ListSnapshot | null> {
    try {
      return await this.listSnapshots.rows(buildId, name);
    } catch {
      return null;
    }
  }

  /**
   * Runs one snapshot answer. ANY throw (an engine bug, a file shape the
   * reader let through) is logged once per read and answers `null`, so the
   * caller goes on with its unchanged database path.
   */
  private async fromSnapshot<T>(read: string, answer: () => Promise<T | null> | T | null): Promise<T | null> {
    try {
      return await answer();
    } catch (err) {
      if (!this.snapshotFailures.has(read)) {
        this.snapshotFailures.add(read);
        logWarn('codex', 'list snapshot answer failed, using the database', { read, err });
      }
      return null;
    }
  }

  /** listByKind answered from the build's list file, or `null` to use the database. */
  private snapshotList(
    kind: CodexKind,
    buildId: string,
    filters: CodexListFilters,
    limit: number,
    offset: number,
  ): Promise<CodexListResult | null> {
    return this.fromSnapshot('list', async () => {
      const snap = await this.snapshotOf(buildId, kind, filters.payload);
      const hit = snap && listFromSnapshot(snap, kind, filters, limit, offset);
      if (!hit) return null;
      return { rows: hit.records.map((r) => mapListRow(kind, r)), count: hit.count };
    });
  }

  /** A head-only count answered from the build's list file, or `null` to use the database. */
  private snapshotCount(
    kind: CodexKind,
    buildId: string,
    filters: CodexListFilters,
    mode: SearchMode,
  ): Promise<number | null> {
    return this.fromSnapshot('count', async () => {
      const snap = await this.snapshotOf(buildId, kind, 'none');
      return snap && countFromSnapshot(snap, kind, filters, mode);
    });
  }

  /** A sibling read (class-name prefix, no filters) answered from the kind file, or `null`. */
  private snapshotSiblings(kind: CodexKind, buildId: string, prefix: string): Promise<CodexListRow[] | null> {
    return this.fromSnapshot('siblings', async () => {
      const snap = await this.snapshotOf(buildId, kind, 'none');
      const records = snap && prefixRowsFromSnapshot(snap, escapeIlike(prefix), SKIN_SIBLING_LIMIT);
      return records ? records.map((r) => mapListRow(kind, r)) : null;
    });
  }

  /**
   * A read of `kind` rows by class name with the payload `keys`, answered from
   * the build's list files: the records found, and the names only the database
   * can answer (`rest`). `null` = no file can (not published, an older file
   * without a key, outage): the caller runs its query for every name.
   */
  private snapshotByName(
    buildId: string,
    kind: CodexKind,
    names: readonly string[],
    keys: readonly string[],
  ): Promise<ByClassName | null> {
    return this.fromSnapshot('by class name', async () => {
      const name = sliceNameFor(kind, keys);
      const slice = await this.snapshotFile(buildId, name);
      if (!slice) return null;
      // A filtered slice cannot tell "not in the build" from "filtered out": the kind file can.
      const all = isWholeTable(slice) ? null : await this.snapshotFile(buildId, kind);
      return recordsByClassName(slice, all, names, keys);
    });
  }

  /** The database path of {@link listByKind} (before the German-name fallback), unchanged. */
  private async listByKindFromDb(
    kind: CodexKind,
    buildId: string,
    filters: CodexListFilters,
    limit: number,
    offset: number,
  ): Promise<CodexListResult> {
    let query = this.filteredListQuery(kind, buildId, filters);

    // manufacturer/ammunition still have name_localized + class_name.
    if (filters.search) query = applySearchTokens(query, filters.search);

    query = query
      .order('name_localized', { ascending: true, nullsFirst: false })
      .order('class_name', { ascending: true })
      .range(offset, offset + limit - 1);

    const { data, count, error } = await query;
    if (error) throw error;

    const mapped = ((data ?? []) as unknown[]).map((r) => mapListRow(kind, r as Record<string, unknown>));
    // The server patterns are a superset ("p4ar" → `*p*4*ar*` also hits a
    // "Caterpillar BIS 2949"); the shared matcher drops those false hits.
    const matches = filters.search ? searchMatcher(filters.search) : null;
    const rows = matches ? mapped.filter((r) => matches(r.nameLocalized, r.classNameSlug)) : mapped;
    // A per-page estimate of the matcher's drops; the snapshot path counts exactly.
    return { rows, count: Math.max(rows.length, (count ?? mapped.length) - (mapped.length - rows.length)) };
  }

  /**
   * How many rows {@link listByKind} would find for these filters (no search,
   * head-only) — the area tree's counts. Null on a failed read.
   */
  async countByKind(kind: CodexKind, filters: CodexListFilters = {}): Promise<number | null> {
    const build = await this.buildOrThrow();
    if (!build) return null;
    const fromFile = await this.snapshotCount(kind, build.id, filters, 'ignore');
    if (fromFile !== null) return fromFile;
    try {
      const { count, error } = await this.filteredListQuery(kind, build.id, filters, true);
      return error ? null : (count ?? 0);
    } catch {
      return null;
    }
  }

  /**
   * The list query of one kind and build with every non-search filter of
   * {@link listByKind} applied — shared by the primary (English ILIKE) search
   * and the German-name fallback, so both honour the same filters and facets.
   */
  private filteredListQuery(kind: CodexKind, buildId: string, filters: CodexListFilters, headOnly = false) {
    let query = this.sb.client
      .from(CODEX_ENTITY_TABLES[kind])
      .select(headOnly ? COUNT_ONLY_SELECT : listSelect(kind, filters.payload), { count: 'exact', head: headOnly })
      .eq('build_id', buildId);

    // "Include variants" is the switch for the raw records — all of them.
    if (!filters.includeVariants) query = applyDefaultBrowseFilters(query, kind);

    if (filters.manufacturer) query = query.eq('manufacturer_code', filters.manufacturer);
    // Ships carry their size class (S1-S6) in the payload, every other kind in a column.
    if (filters.size != null) query = kind === 'ship' ? query.eq('payload->>sizeClass', String(filters.size)) : query.eq('size', filters.size);
    if (filters.grade) query = query.eq('grade', filters.grade);
    if (filters.componentKind && kind === 'component')
      query = query.eq('kind', filters.componentKind);
    if (filters.weaponClass && kind === 'weapon')
      query = query.eq('weapon_class', filters.weaponClass);
    if (filters.subType) query = query.eq('sub_type', filters.subType);
    if (filters.subTypeIn?.length) query = query.in('sub_type', filters.subTypeIn);
    if (filters.subTypeNotIn?.length)
      query = query.or(notInOrNull('sub_type', filters.subTypeNotIn));
    if (filters.attachType && (kind === 'item' || kind === 'weapon'))
      query = query.eq('attach_type', filters.attachType);
    if (filters.attachTypeIn?.length && (kind === 'item' || kind === 'weapon'))
      query = query.in('attach_type', filters.attachTypeIn);
    if (filters.attachTypeNotIn?.length && (kind === 'item' || kind === 'weapon'))
      query = query.or(notInOrNull('attach_type', filters.attachTypeNotIn));
    if (filters.category && kind === 'blueprint') query = query.eq('category', filters.category);
    if (filters.blueprintCategoryIn?.length && kind === 'blueprint')
      query = query.in('category', filters.blueprintCategoryIn);
    if (filters.classNameIn) query = query.in('class_name', filters.classNameIn.length ? filters.classNameIn : ['-']);
    if (filters.classNameMatch) query = query.filter('class_name', 'match', filters.classNameMatch);
    if (filters.classNameNotMatch) query = query.not('class_name', 'match', filters.classNameNotMatch);
    if (kind === 'ship') {
      if (filters.careerIn?.length) query = query.in('payload->>career', filters.careerIn);
      if (filters.crewMin != null) query = query.gte('crew_size', filters.crewMin);
      if (filters.crewMax != null) query = query.lte('crew_size', filters.crewMax);
    }
    return query;
  }

  /**
   * German-name fallback of {@link listByKind} (Codex UX audit 2026-10-02 L05).
   *
   * Design: the PostgREST ILIKE search over `name_localized` + `class_name`
   * stays the primary path — it is index-backed, pages exactly and keeps
   * every filter. Only when it finds NOTHING does this ask `codex_search`
   * (migration 20261002230428) for the class names whose German name matches,
   * capped at {@link GERMAN_SEARCH_MAX_IDS} so the `class_name=in.(…)` URL
   * stays short, and re-runs the same filtered list query restricted to them.
   * Calling the RPC first for every search would turn a broad term ("a",
   * "helm") into an id list too long for a URL.
   *
   * With `names-de.json` and the kind's list file both at hand the same
   * match runs locally ({@link snapshotGermanList}); otherwise the RPC path
   * below runs unchanged.
   *
   * @returns null when the fallback cannot answer (RPC not deployed yet, an
   *   error, no German match) — the caller keeps its empty result.
   */
  private async listByGermanName(
    kind: CodexKind,
    buildId: string,
    filters: CodexListFilters,
    limit: number,
    offset: number,
  ): Promise<CodexListResult | null> {
    const fromFile = await this.snapshotGermanList(kind, buildId, filters, limit, offset);
    if (fromFile) return fromFile.count > 0 ? fromFile : null;
    const ids = await this.searchClassNames(kind, buildId, filters.search ?? '');
    if (ids.length === 0) return null;
    try {
      const { data, count, error } = await this.filteredListQuery(kind, buildId, filters)
        .in('class_name', ids)
        .order('name_localized', { ascending: true, nullsFirst: false })
        .order('class_name', { ascending: true })
        .range(offset, offset + limit - 1);
      if (error) return null;
      const rows = ((data ?? []) as unknown[]).map((r) => mapListRow(kind, r as Record<string, unknown>));
      return { rows, count: Math.max(rows.length, count ?? rows.length) };
    } catch {
      return null;
    }
  }

  /**
   * The German-name fallback from `names-de.json` + the kind's list file
   * (germanListFromSnapshot mirrors the RPC's row test, without its 100-name
   * cut), or `null` when either file is missing or the engine declines — the
   * RPC path then answers.
   */
  private snapshotGermanList(
    kind: CodexKind,
    buildId: string,
    filters: CodexListFilters,
    limit: number,
    offset: number,
  ): Promise<CodexListResult | null> {
    return this.fromSnapshot('german search', async () => {
      const tokens = searchTokens(filters.search ?? '');
      // searchClassNames' guard: without a 3-character token there is no German search.
      if (!tokens.some((t) => t.replace(/\*/g, '').length >= 3)) return { rows: [], count: 0 };
      let names: NamesDe | null;
      try {
        names = await this.listSnapshots.namesDe(buildId);
      } catch {
        return null;
      }
      const forKind = names?.get(kind);
      if (!forKind) return null;
      const snap = await this.snapshotOf(buildId, kind, filters.payload);
      const hit = snap && germanListFromSnapshot(snap, kind, filters, forKind, tokens, limit, offset);
      if (!hit) return null;
      return { rows: hit.records.map((r) => mapListRow(kind, r)), count: hit.count };
    });
  }

  /**
   * Class names whose English OR German name (or class name) contains every
   * token of `term` — the `codex_search` RPC. Never throws: `[]` on any
   * failure, including the RPC not existing yet.
   */
  private async searchClassNames(kind: CodexKind, buildId: string, term: string): Promise<string[]> {
    const tokens = searchTokens(term);
    if (this.searchRpcMissing || !tokens.some((t) => t.replace(/\*/g, '').length >= 3)) return [];
    try {
      const { data, error, status } = await this.sb.client.rpc('codex_search', {
        p_kind: kind,
        p_build: buildId,
        p_tokens: tokens,
        p_limit: GERMAN_SEARCH_MAX_IDS,
        p_offset: 0,
      });
      if (error) {
        this.noteSearchRpcError(error, status);
        return [];
      }
      const names = ((data ?? []) as { class_name?: unknown }[])
        .map((r) => r.class_name)
        .filter((c): c is string => typeof c === 'string' && c !== '');
      return [...new Set(names)];
    } catch {
      return [];
    }
  }

  /**
   * "Did you mean …" for a search that found nothing (Codex UX audit L06):
   * up to three record names (English or German, whichever is closer) of
   * `kind` in the active build whose words resemble `term` —
   * `codex_search_suggest`, word similarity ≥ 0.45, best first, no duplicates.
   *
   * Never throws and never blocks the empty state: resolves to `[]` for a term
   * under three searchable characters, without a build, on any error — and
   * for the rest of the session once the RPC turned out not to exist (the
   * migration may land after this code).
   */
  async suggestNames(kind: CodexKind, term: string): Promise<string[]> {
    const q = normalizeSearch(term).replace(/[\s*]/g, '');
    if (this.searchRpcMissing || q.length < 3) return [];
    try {
      const build = await this.loadCurrentBuild();
      if (!build) return [];
      const { data, error, status } = await this.sb.client.rpc('codex_search_suggest', {
        p_kind: kind,
        p_build: build.id,
        p_term: term.trim().slice(0, 120),
        p_limit: 3,
      });
      if (error) {
        this.noteSearchRpcError(error, status);
        return [];
      }
      const seen = new Set<string>();
      const out: string[] = [];
      for (const row of (data ?? []) as { name?: unknown }[]) {
        const name = typeof row.name === 'string' ? row.name.trim() : '';
        const key = normalizeSearch(name);
        if (!name || seen.has(key)) continue;
        seen.add(key);
        out.push(name);
      }
      return out;
    } catch {
      return [];
    }
  }

  /** Remembers a missing search RPC (PostgREST PGRST202 / HTTP 404) so the session stops asking. */
  private noteSearchRpcError(error: unknown, status?: number): void {
    const e = error as { code?: unknown } | null;
    if (e?.code === 'PGRST202' || status === 404) this.searchRpcMissing = true;
  }

  /**
   * How many records of each kind match a search term under the default
   * browse filters — the index's "also found in …" line (feedback #7: search
   * primarily inside the category, but never hide a match that lives in
   * another one). Head-only count queries, one per kind, run in parallel;
   * a kind whose count fails is simply left out.
   */
  async countSearchMatches(search: string, kinds: readonly CodexKind[]): Promise<Map<CodexKind, number>> {
    const out = new Map<CodexKind, number>();
    // Three searchable characters must survive the tokenizing: `(((` yields
    // nothing, and an empty pattern would count every record of every kind.
    // Every token is AND-ed, so one token of three characters is enough to keep
    // the count narrow; tokens like "p 4" alone would scan whole tables.
    const patterns = ilikeTokenPatterns(search);
    if (!patterns.some((p) => p.replace(/\*/g, '').length >= 3)) return out;
    const safe = patterns.join(' ');
    const term = search.trim();
    const build = await this.loadCurrentBuild();
    if (!build) return out;
    await Promise.all(
      kinds.map(async (kind) => {
        // Cached per build + term + kind: a category switch asks again for
        // the same term, minus one kind and plus the one just left.
        const key = `${build.id}|${safe.toLowerCase()}|${kind}`;
        let pending = this.searchCountCache.get(key);
        if (!pending) {
          pending = this.countOneKind(build.id, kind, term);
          this.searchCountCache.set(key, pending);
          if (this.searchCountCache.size > SEARCH_COUNT_CACHE_MAX) {
            this.searchCountCache.delete(this.searchCountCache.keys().next().value!);
          }
        }
        const count = await pending;
        if (count === null) this.searchCountCache.delete(key); // a failed count is asked again next time
        else if (count > 0) out.set(kind, count);
      }),
    );
    return out;
  }

  /** One head-only count for `countSearchMatches`; null when the query failed. */
  private async countOneKind(buildId: string, kind: CodexKind, term: string): Promise<number | null> {
    // From the file: the same definition as listByKind's count (token groups AND the
    // shared matcher), so "also found in …" matches the list it points at. The
    // database path below cannot run the matcher and stays the token-only superset.
    const fromFile = await this.snapshotCount(kind, buildId, { search: term }, 'list');
    if (fromFile !== null) return fromFile;
    const query = applyDefaultBrowseFilters(
      this.sb.client
        .from(CODEX_ENTITY_TABLES[kind])
        .select(COUNT_ONLY_SELECT, { count: 'exact', head: true })
        .eq('build_id', buildId),
      kind,
    );
    const { count, error } = await applySearchTokens(query, term);
    return error ? null : (count ?? 0);
  }

  /**
   * How many personal-armour pieces the archive holds per attach type, under
   * the default browse filters — the "N im Archiv" hint on a set's open
   * positions. Head-only counts, cached per build: a set switch used to fetch
   * one full ~10 kB payload row per open position just for its count.
   */
  async countItemsByAttachType(attachTypes: readonly string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const build = await this.buildOrThrow();
    if (!build || attachTypes.length === 0) return out;
    if (this.attachTypeCounts?.buildId !== build.id) this.attachTypeCounts = { buildId: build.id, counts: new Map() };
    const cache = this.attachTypeCounts.counts;
    const missing = attachTypes.filter((t) => !cache.has(t));
    if (missing.length) {
      const fromFile = await this.fromSnapshot('attach counts', async () => {
        const snap = await this.snapshotOf(build.id, 'item', 'none');
        if (!snap) return null;
        const counts = new Map<string, number>();
        for (const attachType of missing) {
          const count = countFromSnapshot(snap, 'item', { attachType }, 'ignore');
          if (count !== null) counts.set(attachType, count);
        }
        return counts;
      });
      for (const [t, n] of fromFile ?? []) cache.set(t, n);
    }
    await Promise.all(
      attachTypes
        .filter((t) => !cache.has(t))
        .map(async (attachType) => {
          const { count, error } = await applyDefaultBrowseFilters(
            this.sb.client
              .from(CODEX_ENTITY_TABLES['item'])
              .select(COUNT_ONLY_SELECT, { count: 'exact', head: true })
              .eq('build_id', build.id),
            'item',
          ).eq('attach_type', attachType);
          if (error) throw error;
          cache.set(attachType, count ?? 0);
        }),
    );
    for (const t of attachTypes) {
      const count = cache.get(t);
      if (count != null) out.set(t, count);
    }
    return out;
  }

  /**
   * The COMPLETE manufacturer/size/grade/component-kind facet values for one
   * kind, under the current build and the same default browse filters
   * `listByKind` applies — the source for the index's filter dropdowns, which
   * a 60-row page cannot represent on its own (AUD-063). Cached per build +
   * kind; a failed or not-yet-deployed RPC (this ships before the migration
   * necessarily has) returns null so the caller can fall back to the
   * row-derived options instead of breaking the page.
   */
  async facetValues(kind: CodexKind): Promise<CodexFacetValues | null> {
    const build = await this.buildOrThrow();
    if (!build) return null;
    const key = `${build.id}|${kind}`;
    let pending = this.facetValuesCache.get(key);
    if (!pending) {
      // Only the current build's answers stay cached — a patch switch must
      // not keep serving a stale build's facets under the new key's neighbour.
      for (const cached of this.facetValuesCache.keys()) {
        if (!cached.startsWith(`${build.id}|`)) this.facetValuesCache.delete(cached);
      }
      pending = this.fetchFacetValues(build.id, kind);
      this.facetValuesCache.set(key, pending);
    }
    const result = await pending;
    if (result === null) this.facetValuesCache.delete(key); // a failed read is asked again next time
    return result;
  }

  /**
   * The ship size classes (S1-S6) present in a build, ascending. They live in
   * `payload.sizeClass` (extractor, 2026-11-06), so a build uploaded before
   * that has none — the size facet then stays hidden. Never throws.
   */
  private async shipSizeClasses(buildId: string): Promise<number[]> {
    try {
      const { data, error } = await this.sb.client
        .from('codex_ships')
        .select('sizeClass:payload->>sizeClass')
        .eq('build_id', buildId)
        .not('payload->>sizeClass', 'is', null)
        .limit(1000);
      if (error || !data) return [];
      const sizes = new Set<number>();
      for (const row of data as { sizeClass: string | null }[]) {
        const n = Number(row.sizeClass);
        if (Number.isInteger(n) && n >= 1 && n <= 6) sizes.add(n);
      }
      return [...sizes].sort((a, b) => a - b);
    } catch {
      return [];
    }
  }

  /**
   * facetValues from the build's facets.json (the RPC answer stored verbatim)
   * plus, for ships, the size classes of the ship file; `null` = use the database.
   */
  private async facetValuesFromSnapshot(buildId: string, kind: CodexKind): Promise<CodexFacetValues | null> {
    let facets: Record<string, unknown> | null;
    try {
      facets = await this.listSnapshots.facets(buildId);
    } catch {
      return null;
    }
    const d = facets?.[kind];
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    const r = d as Record<string, unknown>;
    let sizes: number[];
    if (kind === 'ship') {
      const ships = await this.snapshotOf(buildId, 'ship', ['sizeClass']);
      sizes = ships ? shipSizeClassesOf(ships) : await this.shipSizeClasses(buildId);
    } else {
      sizes = ((r['sizes'] as unknown[]) ?? []) as number[];
    }
    return {
      manufacturers: ((r['manufacturers'] as unknown[]) ?? []) as CodexFacetValues['manufacturers'],
      sizes,
      grades: ((r['grades'] as unknown[]) ?? []) as string[],
      componentKinds: ((r['componentKinds'] as unknown[]) ?? []) as string[],
    };
  }

  private async fetchFacetValues(buildId: string, kind: CodexKind): Promise<CodexFacetValues | null> {
    const fromFile = await this.fromSnapshot('facets', () => this.facetValuesFromSnapshot(buildId, kind));
    if (fromFile) return fromFile;
    try {
      const { data, error } = await this.sb.client.rpc('codex_facet_values', {
        p_build_id: buildId,
        p_kind: kind,
      });
      if (error) logWarn('codex', 'facet values failed', { kind, error });
      if (error || !data) return null;
      const d = data as Record<string, unknown>;
      return {
        manufacturers: ((d['manufacturers'] as unknown[]) ?? []) as CodexFacetValues['manufacturers'],
        sizes: kind === 'ship' ? await this.shipSizeClasses(buildId) : (((d['sizes'] as unknown[]) ?? []) as number[]),
        grades: ((d['grades'] as unknown[]) ?? []) as string[],
        componentKinds: ((d['componentKinds'] as unknown[]) ?? []) as string[],
      };
    } catch (error) {
      logWarn('codex', 'facet values failed', { kind, error });
      return null;
    }
  }

  /**
   * On-foot armour cohort ratings (protection/mobility/g-force/heat/cold/
   * radiation/scrub/carry percentiles) for exactly the given class names,
   * under the current build — the source for the set page's rating card
   * (`set-rating.ts` `rankSet`/`lensValueFor`). Cached per build + class-name
   * set. A failed read answers `{ failed: true, error }` so the card can say so
   * and offer a retry (AUD-016); it is never cached. A failed build lookup
   * throws, like every other reader.
   */
  async armorRating(classNames: readonly string[]): Promise<ArmorRatingResult> {
    const build = await this.buildOrThrow();
    if (classNames.length === 0) return { rows: [] };
    if (!build) return { rows: null };
    const key = `${build.id}|${[...classNames].sort().join(',')}`;
    let pending = this.armorRatingCache.get(key);
    if (!pending) {
      // Only the current build's answers stay cached — a patch switch must
      // not keep serving a stale build's ratings under the new key's neighbour.
      for (const cached of this.armorRatingCache.keys()) {
        if (!cached.startsWith(`${build.id}|`)) this.armorRatingCache.delete(cached);
      }
      pending = this.fetchArmorRating(build.id, classNames);
      this.armorRatingCache.set(key, pending);
    }
    const result = await pending;
    // A failed or empty read is asked again next time.
    if ('failed' in result || result.rows === null) this.armorRatingCache.delete(key);
    return result;
  }

  private async fetchArmorRating(
    buildId: string,
    classNames: readonly string[],
  ): Promise<ArmorRatingResult> {
    let lastError: unknown = null;
    // A cold cache can run into the statement timeout (57014) or a 5xx; the
    // second, warm call answers well under 2 s — so one automatic retry.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { data, error, status } = await this.sb.client.rpc('codex_armor_rating', {
          p_build_id: buildId,
          p_class_names: [...classNames],
        });
        if (!error) return { rows: (data as ArmorRatingRow[] | null) ?? null };
        lastError = error;
        const transient = (error as { code?: string }).code === '57014' || (status ?? 0) >= 500;
        if (!transient) break;
      } catch (error) {
        lastError = error;
        break;
      }
    }
    logWarn('codex', 'armorRating failed', { buildId, error: lastError });
    return { failed: true, error: lastError };
  }

  /**
   * Facet columns of EVERY weapon in the current build — the source the browse
   * taxonomy counts its categories from (codex-weapon-taxonomy).
   *
   * Deliberately not a per-bucket `count` query: that would be one round trip
   * per category (14 of them) instead of the two paged reads it takes to pull
   * three tiny columns for ~1.3k rows. Cached per build id, because the build
   * only changes when a new catalog is ingested.
   */
  /**
   * Output class name → blueprint class name for every ship blueprint of the
   * current build (`Vehicle*` categories, ~500 rows): which loadout cards get a
   * quality control. One paged read of two small fields, cached per build.
   */
  async craftableOutputs(): Promise<ReadonlyMap<string, string>> {
    const build = await this.loadCurrentBuild();
    if (!build) return new Map();
    if (this.craftableCache?.buildId === build.id) return this.craftableCache.map;
    const map = new Map<string, string>();
    const page = 1000;
    for (let offset = 0; offset < 10_000; offset += page) {
      const { data, error } = await this.sb.client
        .from(CODEX_ENTITY_TABLES['blueprint'])
        .select('class_name, output:payload->outputs->0->>className')
        .eq('build_id', build.id)
        .like('category', 'Vehicle%')
        .order('class_name', { ascending: true })
        .range(offset, offset + page - 1);
      if (error) throw error;
      const rows = (data ?? []) as unknown as { class_name: string; output: string | null }[];
      for (const r of rows) if (r.output && !map.has(r.output)) map.set(r.output, r.class_name);
      if (rows.length < page) break;
    }
    this.craftableCache = { buildId: build.id, map };
    return map;
  }

  /** The full blueprint payload (raw recipe included) of one blueprint class. */
  async blueprintPayload(blueprintClassName: string): Promise<unknown | null> {
    const build = await this.loadCurrentBuild();
    if (!build) return null;
    const key = `${build.id}:${blueprintClassName}`;
    const hit = this.blueprintPayloadCache.get(key);
    if (hit) return hit;
    const p = (async () => {
      const { data, error } = await this.sb.client
        .from(CODEX_ENTITY_TABLES['blueprint'])
        .select('payload')
        .eq('build_id', build.id)
        .eq('class_name', blueprintClassName)
        .maybeSingle();
      if (error) throw error;
      return (data as { payload?: unknown } | null)?.payload ?? null;
    })();
    this.blueprintPayloadCache.set(key, p);
    p.catch(() => this.blueprintPayloadCache.delete(key));
    return p;
  }

  private craftableCache: { buildId: string; map: Map<string, string> } | null = null;
  private readonly blueprintPayloadCache = new Map<string, Promise<unknown | null>>();

  async weaponFacets(): Promise<WeaponFacetRow[]> {
    const build = await this.loadCurrentBuild();
    if (!build) return [];
    if (this.weaponFacetCache?.buildId === build.id) return this.weaponFacetCache.rows;

    // Every weapon row of the build, variants included. The file is in list
    // order, not class_name order: the taxonomy only counts these rows.
    const fromFile = await this.fromSnapshot('weapon facets', async () => {
      const snap = await this.snapshotOf(build.id, 'weapon', 'none');
      if (!snap) return null;
      const at = (r: readonly unknown[], c: string) => (r[snap.col.get(c)!] as string | null) ?? null;
      return snap.rows.map((r) => ({
        weaponClass: at(r, 'weapon_class'),
        attachType: at(r, 'attach_type'),
        subType: at(r, 'sub_type'),
        isVariant: r[snap.col.get('is_variant')!] === true,
        size: snap.col.has('size') ? ((r[snap.col.get('size')!] as number | null) ?? null) : null,
      }));
    });
    if (fromFile) {
      this.weaponFacetCache = { buildId: build.id, rows: fromFile };
      return fromFile;
    }

    const page = 1000; // PostgREST caps a response at 1000 rows
    const out: WeaponFacetRow[] = [];
    for (let offset = 0; offset < WEAPON_FACET_HARD_CAP; offset += page) {
      const { data, error } = await this.sb.client
        .from(CODEX_ENTITY_TABLES['weapon'])
        .select('weapon_class, attach_type, sub_type, is_variant, size')
        .eq('build_id', build.id)
        .order('class_name', { ascending: true })
        .range(offset, offset + page - 1);
      if (error) throw error;
      const rows = (data ?? []) as unknown as Record<string, unknown>[];
      for (const r of rows) {
        out.push({
          weaponClass: (r['weapon_class'] as string | null) ?? null,
          attachType: (r['attach_type'] as string | null) ?? null,
          subType: (r['sub_type'] as string | null) ?? null,
          isVariant: r['is_variant'] === true,
          size: (r['size'] as number | null) ?? null,
        });
      }
      if (rows.length < page) break;
    }
    this.weaponFacetCache = { buildId: build.id, rows: out };
    return out;
  }

  /**
   * The WHOLE on-foot catalog of one category (FPS weapons or personal armour)
   * in one go, slim: the promoted columns plus the only three payload fields a
   * list card reads (name, preview image, manufacturer). Weapons are
   * `codex_weapons` with `weapon_class = 'FPS'`; armour is `codex_items` with a
   * personal-armour `attach_type` (`Char_Armor_*` — plain `Armor` is SHIP hull
   * armour, a different thing entirely).
   *
   * Why not pages: `/codex/fps` folds file variants and liveries into one card,
   * and folding per 60-row page split families at the page edge — the C54's
   * seven liveries showed as seven cards because the base record sorted onto
   * page two — and turned the result count into an estimate. The full payload
   * was also ~10 kB per armour row (~600 kB per 60-card page) for 3 % of it on
   * screen; slim, all 2.4k armour rows are ~1.3 MB before compression — about
   * two of the old pages. Same default filters as {@link listByKind}. Cached
   * per build, category, variant switch and `lean`.
   *
   * `lean` drops the three payload fields: the row then carries the promoted
   * columns only (`payload` is `{}`). Reading `payload->…` detoasts ~10 kB per
   * armour row — the full 2 438-row armour catalog took ~1.95 s per 1 000-row
   * page on LIVE 4.10.2 (26 k buffers) against 9 ms without, and three such
   * pages side by side hit the 8 s authenticated statement timeout (57014).
   * Callers that never render a card (the landing's newest-item pick) ask lean.
   */
  async listFpsCatalog(
    category: 'weapon' | 'armor',
    includeVariants = false,
    lean = false,
  ): Promise<CodexListRow[]> {
    const build = await this.buildOrThrow();
    if (!build) return [];
    const run = async (): Promise<CodexListRow[]> => {
      const kind: CodexKind = category === 'weapon' ? 'weapon' : 'item';
      const fromFileRows = await this.fromSnapshot('fps catalog', async () => {
      const snap = await this.snapshotOf(build.id, kind, 'card');
      const fromFile = snap && CARD_PAYLOAD_KEYS.every((k) => snap.key.has(k))
        ? matchRows(
            snap,
            kind,
            category === 'weapon'
              ? { weaponClass: 'FPS', includeVariants }
              : { attachTypeIn: [...FPS_ARMOR_ATTACH_TYPES], includeVariants },
            'ignore',
          )
        : null;
      if (snap && fromFile) {
        const col = (r: readonly unknown[], c: string) => r[snap.col.get(c)!] ?? null;
        const key = (r: readonly unknown[], k: string) => r[snap.key.get(k)!] ?? null;
        return fromFile.slice(0, FPS_CATALOG_HARD_CAP).map((r) => {
          const record: Record<string, unknown> = {};
          for (const c of ['class_name', 'name_localized', 'manufacturer_code', 'attach_type', 'sub_type', 'size', 'grade', 'is_variant']) {
            record[c] = col(r, c);
          }
          if (category === 'weapon') record['weapon_class'] = col(r, 'weapon_class');
          record['payload'] = lean
            ? {}
            : { name: key(r, 'name'), previewImage: key(r, 'previewImage'), manufacturer: key(r, 'manufacturer') };
          return mapListRow(kind, record);
        });
      }
      return null;
      });
      if (fromFileRows) return fromFileRows;
      const select = [
        'class_name, name_localized, manufacturer_code, attach_type, sub_type, size, grade, is_variant',
        ...(category === 'weapon' ? ['weapon_class'] : []),
        ...(lean ? [] : ['name:payload->name, previewImage:payload->previewImage, manufacturer:payload->manufacturer']),
      ].join(', ');
      const page = 1000; // PostgREST caps a response at 1000 rows
      const pageAt = async (offset: number, withCount: boolean) => {
        let query = this.sb.client
          .from(CODEX_ENTITY_TABLES[kind])
          .select(select, withCount ? { count: 'exact' } : undefined)
          .eq('build_id', build.id);
        query =
          category === 'weapon'
            ? query.eq('weapon_class', 'FPS')
            : query.in('attach_type', [...FPS_ARMOR_ATTACH_TYPES]);
        if (!includeVariants) query = applyDefaultBrowseFilters(query, kind);
        const { data, count, error } = await query
          .order('name_localized', { ascending: true, nullsFirst: false })
          .order('class_name', { ascending: true })
          .range(offset, offset + page - 1);
        if (error) throw error;
        return { rows: (data ?? []) as unknown as Record<string, unknown>[], count };
      };

      // The first page brings the total along; the others are then read side
      // by side — armour (~2.4k rows) took three round trips one after another.
      const first = await pageAt(0, true);
      const pages = [first.rows];
      if (first.count != null) {
        const offsets: number[] = [];
        for (let o = page; o < Math.min(first.count, FPS_CATALOG_HARD_CAP); o += page) offsets.push(o);
        pages.push(...(await Promise.all(offsets.map((o) => pageAt(o, false)))).map((p) => p.rows));
      } else {
        // No total came back: page on until a short page, as before.
        for (let o = page, last = first.rows; last.length === page && o < FPS_CATALOG_HARD_CAP; o += page) {
          last = (await pageAt(o, false)).rows;
          pages.push(last);
        }
      }
      if ((first.count ?? 0) > FPS_CATALOG_HARD_CAP) {
        // Five times today's largest category — reaching it means the list
        // stopped early and its "exact" count is not. Loud, not silent.
        logWarn('codex', `listFpsCatalog(${category}) stopped at the ${FPS_CATALOG_HARD_CAP}-row cap`);
      }
      return pages.flat().map((r) =>
        mapListRow(kind, {
          ...r,
          payload: lean ? {} : { name: r['name'], previewImage: r['previewImage'], manufacturer: r['manufacturer'] },
        }),
      );
    };
    const key = `${build.id}|${category}|${includeVariants}|${lean}`;
    let hit = this.fpsCatalogCache.get(key);
    if (!hit) {
      // Only the current build's catalogs stay: each is 1–5 MB, and every
      // patch the reader switched to would otherwise stay cached all session.
      for (const cached of this.fpsCatalogCache.keys()) {
        if (!cached.startsWith(`${build.id}|`)) this.fpsCatalogCache.delete(cached);
      }
      // A failed read must not stick: drop it so the retry button reads again.
      hit = run().catch((err) => {
        this.fpsCatalogCache.delete(key);
        throw err;
      });
      this.fpsCatalogCache.set(key, hit);
    }
    return hit;
  }

  /**
   * The named top-level payload keys of a set of rows of one kind, picked
   * server-side: the second half of a slim list read. The list brought no
   * payload, and only the rows that need one (a class cohort, not the 200
   * candidates) fetch the few keys they read. Keyed by class name; a class
   * without a row is absent.
   */
  async getPayloadKeys(
    kind: CodexKind,
    classNames: readonly string[],
    keys: readonly string[],
  ): Promise<Map<string, Record<string, unknown>>> {
    const out = new Map<string, Record<string, unknown>>();
    const build = await this.loadCurrentBuild();
    const names = Array.from(new Set(classNames.filter(Boolean)));
    if (!build || names.length === 0 || keys.length === 0) return out;
    const fromFile = await this.snapshotByName(build.id, kind, names, keys);
    if (fromFile) for (const [cn, r] of fromFile.records) out.set(cn, payloadFromAliases(r));
    const rest = fromFile ? fromFile.rest : names;
    if (rest.length === 0) return out;
    const select = ['class_name', ...keys.map((k) => `${PAYLOAD_ALIAS}${k}:payload->${k}`)].join(', ');
    await forEachLimited(chunk(rest, 100), PAYLOAD_READS_IN_FLIGHT, async (slice) => {
      const { data, error } = await this.sb.client
        .from(CODEX_ENTITY_TABLES[kind])
        .select(select)
        .eq('build_id', build.id)
        .in('class_name', slice);
      if (error) throw error;
      for (const r of (data ?? []) as unknown as Record<string, unknown>[]) {
        out.set(r['class_name'] as string, payloadFromAliases(r));
      }
    });
    return out;
  }

  /**
   * Candidate livery siblings of one entity, for the detail view's skin picker
   * (feedback d5e39f86). Reads the current build by class-name PREFIX — the
   * first three underscore segments, `gmni_pistol_ballistic` for
   * `gmni_pistol_ballistic_01_cen01` — which is a cheap superset of the family;
   * `resolveSkinGroup` decides what actually belongs to it, so an over-wide
   * match costs nothing (`_` is a single-character wildcard in `ilike`, which
   * only ever widens it further).
   *
   * Kinds without liveries return an empty list without a round trip. Ship
   * liveries are a separate pipeline entirely (`ship_skins` / the Showroom),
   * and neither manufacturers, ammunition nor blueprints are painted.
   */
  async listSkinSiblings(kind: CodexKind, classNameSlug: string): Promise<CodexListRow[]> {
    if (kind !== 'weapon' && kind !== 'item' && kind !== 'component') return [];
    const build = await this.loadCurrentBuild();
    if (!build) return [];
    const fromFile = await this.snapshotSiblings(kind, build.id, skinQueryPrefix(classNameSlug));
    if (fromFile) return fromFile;

    const { data, error } = await this.sb.client
      .from(CODEX_ENTITY_TABLES[kind])
      .select(listSelect(kind, 'none'))
      .eq('build_id', build.id)
      .ilike('class_name', `${escapeIlike(skinQueryPrefix(classNameSlug))}%`)
      .order('class_name', { ascending: true })
      .limit(SKIN_SIBLING_LIMIT);
    if (error) throw error;
    return ((data ?? []) as unknown[]).map((r) => mapListRow(kind, r as Record<string, unknown>));
  }

  /**
   * Candidate edition siblings of one ship, for the detail view's variant
   * picker (feedback 77ecad2a). Reads the current build by class-name PREFIX —
   * manufacturer + model, `AEGS_Idris` for `AEGS_Idris_P_Collector_Military` —
   * which is a cheap superset of the family; `resolveEditionGroup` decides what
   * actually belongs to it, so an over-wide match costs nothing.
   *
   * Ships only: the edition rule reads a class-name lineage that only the
   * vehicle catalog carries. Weapon liveries are `listSkinSiblings`.
   */
  async listEditionSiblings(kind: CodexKind, classNameSlug: string): Promise<CodexListRow[]> {
    if (kind !== 'ship') return [];
    const build = await this.loadCurrentBuild();
    if (!build) return [];
    const fromFile = await this.snapshotSiblings(kind, build.id, editionQueryPrefix(classNameSlug));
    if (fromFile) return fromFile;

    const { data, error } = await this.sb.client
      .from(CODEX_ENTITY_TABLES[kind])
      .select(listSelect(kind, 'none'))
      .eq('build_id', build.id)
      .ilike('class_name', `${escapeIlike(editionQueryPrefix(classNameSlug))}%`)
      .order('class_name', { ascending: true })
      .limit(SKIN_SIBLING_LIMIT);
    if (error) throw error;
    return ((data ?? []) as unknown[]).map((r) => mapListRow(kind, r as Record<string, unknown>));
  }

  /**
   * One entity's localized strings. The strings are derived from the payloads
   * (a view since 20261102100000) and only readable through this RPC, which
   * insists on a build and a class. Until the migration is live the RPC is
   * missing and the view still answers.
   */
  private async entityStrings(buildId: string, classNameSlug: string) {
    const res = await this.sb.client.rpc('codex_entity_strings_for', {
      p_build_id: buildId,
      p_class_name: classNameSlug,
    });
    if (res.error?.code !== 'PGRST202') return res;
    return this.sb.client
      .from('codex_entity_strings')
      .select('entity_class_name, entity_kind, lang, field, value, loc_key')
      .eq('build_id', buildId)
      .eq('entity_class_name', classNameSlug);
  }

  /** Entity row + its hardpoints + its localized strings, for the detail view. */
  async getDetail(kind: CodexKind, classNameSlug: string): Promise<CodexDetail | null> {
    // A read the link press started (core/prefetch) is taken once, while it is fresh.
    const key = `${kind}:${classNameSlug}`;
    const warm = this.detailWarm.get(key);
    if (warm) {
      this.detailWarm.delete(key);
      if (Date.now() - warm.at < DETAIL_WARM_TTL_MS) {
        try {
          return await warm.read;
        } catch {
          /* the prefetch failed: read again below, the page owns the error */
        }
      }
    }
    return this.readDetail(kind, classNameSlug);
  }

  /**
   * Starts the detail read of an entry the reader is about to open (a press on its link,
   * core/prefetch), so the page finds it in flight. The next {@link getDetail} for the
   * same entry takes it once; an unused one expires after {@link DETAIL_WARM_TTL_MS}.
   */
  prefetchDetail(kind: CodexKind, classNameSlug: string): Promise<CodexDetail | null> {
    const key = `${kind}:${classNameSlug}`;
    const hit = this.detailWarm.get(key);
    if (hit && Date.now() - hit.at < DETAIL_WARM_TTL_MS) return hit.read;
    const read = this.readDetail(kind, classNameSlug);
    read.catch(() => {
      if (this.detailWarm.get(key)?.read === read) this.detailWarm.delete(key);
    });
    this.detailWarm.set(key, { at: Date.now(), read });
    return read;
  }

  private readonly detailWarm = new Map<string, { at: number; read: Promise<CodexDetail | null> }>();

  private async readDetail(kind: CodexKind, classNameSlug: string): Promise<CodexDetail | null> {
    const build = await this.buildOrThrow();
    if (!build) return null;
    return this.fetchDetailForBuild(kind, classNameSlug, build.id);
  }

  /**
   * Same shape as {@link getDetail}, but for an ARBITRARY build id instead of
   * the reader's currently-selected one — the patch-Δ view's second read side
   * (concept decision 4). Callers diff the two results with
   * `codex-build-compare.ts`. Ship-only: the Holotable patch selector never
   * needs non-ship kinds build-scoped.
   */
  async shipDetailForBuild(className: string, buildId: string): Promise<CodexDetail | null> {
    return this.fetchDetailForBuild('ship', className, buildId);
  }

  /** The same build-scoped read for any kind — the item page's Änderungen tab diffs two builds' payloads. */
  async detailForBuild(kind: CodexKind, className: string, buildId: string): Promise<CodexDetail | null> {
    return this.fetchDetailForBuild(kind, className, buildId);
  }

  /** The builds a patch comparison can use (newest first), failing loudly — see {@link recentLiveBuildsOrThrow}. */
  async comparisonBuilds(limit = 6): Promise<CodexBuild[]> {
    return this.recentLiveBuildsOrThrow(limit);
  }

  private async fetchDetailForBuild(
    kind: CodexKind,
    classNameSlug: string,
    buildId: string,
  ): Promise<CodexDetail | null> {
    const table = CODEX_ENTITY_TABLES[kind];
    const [rowRes, portsRes, stringsRes] = await Promise.all([
      this.sb.client
        .from(table)
        .select('*')
        .eq('build_id', buildId)
        .eq('class_name', classNameSlug)
        .maybeSingle(),
      this.sb.client
        .from('codex_item_ports')
        .select('*')
        .eq('build_id', buildId)
        .eq('parent_class_name', classNameSlug)
        .order('port_index', { ascending: true }),
      this.entityStrings(buildId, classNameSlug),
    ]);

    if (rowRes.error) throw rowRes.error;
    // A failed ports/strings read used to render as "no ports" (empty
    // loadouts); it is a failed load and gets the detail page's error card.
    if (portsRes.error) throw portsRes.error;
    if (stringsRes.error) throw stringsRes.error;
    if (!rowRes.data) return null;

    const row = rowRes.data as Record<string, unknown>;
    return {
      classNameSlug,
      kind,
      row,
      payload: row['payload'],
      ports: ((portsRes.data ?? []) as unknown[]).map((p) => mapPort(p as Record<string, unknown>)),
      strings: ((stringsRes.data ?? []) as unknown[]).map((s) =>
        mapString(s as Record<string, unknown>),
      ),
    };
  }

  /**
   * Every build the reader can pick from the patch selector, newest first
   * (concept decision 4). Defaults to the LIVE channel — same source
   * {@link recentLiveBuilds} reads, just with the selector's larger limit
   * instead of the diff's fixed 2. `failed` tells a failed read apart from an
   * empty channel (same shape as `ShipSkinsService.listSkins`).
   */
  async buildsForChannel(channel = 'LIVE', limit = 30): Promise<{ builds: CodexBuild[]; failed: boolean }> {
    try {
      // finalized_at filter follows with fix/d02-finalized-filter
      const { data, error } = await this.sb.client
        .from('codex_builds')
        .select(
          'id, channel, patch_version, build_number, schema_version, quality_score, tool_version, entity_counts, is_current, extracted_at',
        )
        .eq('channel', channel)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return { builds: ((data ?? []) as Record<string, unknown>[]).map(mapBuild), failed: false };
    } catch (err) {
      logWarn('codex', 'builds for channel failed', { channel, error: err });
      return { builds: [], failed: true };
    }
  }

  /** Memoized {@link silhouette} reads, invalidated by a change of build. */
  private silhouetteCache = new Map<string, HoloSilhouette | null>();

  /**
   * The Holotable outline + hardpoint anchors for one entity in the CURRENT
   * build (wave0-research §C1/§C2). Returns `null` when no row exists OR the
   * row fails {@link parseHoloSilhouette}'s validation — both cases render the
   * same §C3 neutral placeholder, never a guessed shape.
   */
  /** False once the view answered that `edges` does not exist yet (migration 20261108222000 not deployed). */
  private silhouetteEdges = true;

  private silhouetteColumns(): string {
    return `kind, class_name, channel, patch_version, build_number, view_box, path, ${this.silhouetteEdges ? 'edges, ' : ''}bbox, anchors, unresolved, meta, generated_at`;
  }

  /** A read that failed only because `edges` is missing: drop the column for this session and say to retry. */
  private dropMissingEdges(error: { code?: string; message?: string }): boolean {
    if (!this.silhouetteEdges || error.code !== '42703' || !/edges/.test(error.message ?? '')) return false;
    this.silhouetteEdges = false;
    logWarn('codex', 'codex_silhouettes has no edges column yet, reading without it');
    return true;
  }

  /**
   * The rows of `classNames` from the build's shard files, or `null` when the
   * files cannot answer (the caller then runs its unchanged query). Never throws.
   */
  private async silhouetteRowsFromShards(
    buildId: string,
    kind: SilhouetteKind,
    classNames: readonly string[],
  ): Promise<SilhouetteShardAnswer | null> {
    return this.fromSnapshot('silhouettes', () => this.silhouetteShards.resolve(buildId, kind, classNames));
  }

  async silhouette(kind: SilhouetteKind, className: string): Promise<HoloSilhouette | null> {
    const build = await this.loadCurrentBuild();
    if (!build) return null;
    const cacheKey = `${build.id}:${kind}:${className}`;
    if (this.silhouetteCache.has(cacheKey)) return this.silhouetteCache.get(cacheKey)!;
    const filed = await this.silhouetteRowsFromShards(build.id, kind, [className]);
    if (filed && filed.open.length === 0) {
      const parsed = parseHoloSilhouette(filed.rows.get(className));
      this.silhouetteCache.set(cacheKey, parsed);
      return parsed;
    }
    const read = () =>
      this.sb.client
        .from('codex_silhouettes')
        .select(this.silhouetteColumns())
        .eq('build_id', build.id)
        .eq('kind', kind)
        .eq('class_name', className)
        .maybeSingle();
    let { data, error } = await read();
    if (error && this.dropMissingEdges(error)) ({ data, error } = await read());
    // wave 1.5 fix (redteam should-fix): a transport ERROR is not the same
    // fact as "no row exists" — memoizing null on error would permanently
    // hide a silhouette that is really just one flaky request away, for the
    // rest of this build's session. Only a genuine empty/invalid result gets
    // cached; an error is retried on the next call.
    if (error) {
      logWarn('codex', 'silhouette read failed', { kind, className, error });
      return null;
    }
    const parsed = data ? parseHoloSilhouette(data as unknown as Record<string, unknown>) : null;
    this.silhouetteCache.set(cacheKey, parsed);
    return parsed;
  }

  /**
   * Batch read of {@link silhouette} for the tile view (wave 1.5 should-fix:
   * uploader emits `kind='armor'` for entities that land in `codex_items`,
   * web `kind='item'` — this is the batch companion the tile view needs,
   * `.in('class_name', …)` chunked at 200 like every other batch read in this
   * service, and memoized per `${build}:${kind}:${className}` entry so a
   * later single {@link silhouette} call for the same entity is a cache hit).
   * Skips `classNames` already in {@link silhouetteCache} for the current
   * build. Missing/invalid rows are simply absent from the returned map —
   * same §C3 neutral-placeholder contract as a single miss.
   */
  async silhouettes(kind: SilhouetteKind, classNames: string[]): Promise<Map<string, HoloSilhouette>> {
    const result = new Map<string, HoloSilhouette>();
    const build = await this.loadCurrentBuild();
    if (!build || classNames.length === 0) return result;

    const unique = Array.from(new Set(classNames));
    const toFetch: string[] = [];
    for (const className of unique) {
      const cacheKey = `${build.id}:${kind}:${className}`;
      if (this.silhouetteCache.has(cacheKey)) {
        const cached = this.silhouetteCache.get(cacheKey);
        if (cached) result.set(className, cached);
      } else {
        toFetch.push(className);
      }
    }
    if (toFetch.length === 0) return result;

    // The build's shard files first; what they cannot answer (not published, an outage) stays in toFetch.
    const filed = await this.silhouetteRowsFromShards(build.id, kind, toFetch);
    if (filed) {
      for (const [className, row] of filed.rows) {
        const parsed = parseHoloSilhouette(row);
        this.silhouetteCache.set(`${build.id}:${kind}:${className}`, parsed);
        if (parsed) result.set(className, parsed);
      }
      for (const className of filed.absent) this.silhouetteCache.set(`${build.id}:${kind}:${className}`, null);
      toFetch.length = 0;
      toFetch.push(...filed.open);
      if (toFetch.length === 0) return result;
    }

    const CHUNK = 200;
    for (let i = 0; i < toFetch.length; i += CHUNK) {
      const chunk = toFetch.slice(i, i + CHUNK);
      const read = () =>
        this.sb.client
          .from('codex_silhouettes')
          .select(this.silhouetteColumns())
          .eq('build_id', build.id)
          .eq('kind', kind)
          .in('class_name', chunk);
      let { data, error } = await read();
      if (error && this.dropMissingEdges(error)) ({ data, error } = await read());
      if (error) {
        // Transport error: leave this chunk's entries unmemoized, retryable later.
        logWarn('codex', 'silhouette chunk failed', { kind, count: chunk.length, error });
        continue;
      }

      const seen = new Set<string>();
      for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
        const className = row['class_name'] as string;
        seen.add(className);
        const parsed = parseHoloSilhouette(row);
        this.silhouetteCache.set(`${build.id}:${kind}:${className}`, parsed);
        if (parsed) result.set(className, parsed);
      }
      for (const className of chunk) {
        if (!seen.has(className)) this.silhouetteCache.set(`${build.id}:${kind}:${className}`, null);
      }
    }
    return result;
  }

  /**
   * Resolve a default-loadout `entityClassName` to its kind, so the detail
   * view can deep-link. Looks the className up across weapon/component/item
   * tables (cheap: indexed exact match, head-only). Returns null if unknown.
   */
  async resolveKind(className: string): Promise<CodexKind | null> {
    const build = await this.loadCurrentBuild();
    if (!build) return null;
    const candidates: CodexKind[] = ['weapon', 'component', 'item', 'ship', 'ammunition'];
    for (const kind of candidates) {
      const { count, error } = await this.sb.client
        .from(CODEX_ENTITY_TABLES[kind])
        .select('class_name', { count: 'exact', head: true })
        .eq('build_id', build.id)
        .eq('class_name', className);
      if (!error && (count ?? 0) > 0) return kind;
    }
    return null;
  }

  /**
   * Batch-resolve a set of class names to their kind + display fields, for the
   * default-loadout view. One query per entity table (`.in(class_name, …)`)
   * instead of N×5 head-count probes — first table that owns a class name wins.
   * Names that resolve to none are simply absent from the map; a failed read
   * throws, so "not in the build" is never said of something nobody could look up.
   */
  async resolveEntities(classNames: string[]): Promise<Map<string, ResolvedEntity>> {
    const out = new Map<string, ResolvedEntity>();
    const build = await this.buildOrThrow();
    const names = Array.from(new Set(classNames.filter(Boolean)));
    if (!build || names.length === 0) return out;

    // Column set per table — only columns that exist on each table.
    const selects: Partial<Record<CodexKind, string>> = {
      weapon: 'class_name, name_localized, manufacturer_code, size, grade, name:payload->name',
      component: 'class_name, name_localized, manufacturer_code, size, grade, name:payload->name',
      item: 'class_name, name_localized, manufacturer_code, size, grade, name:payload->name',
      ship: 'class_name, guid, name_localized, manufacturer_code, name:payload->name',
      ammunition: 'class_name, name_localized, size, name:payload->name',
    };

    // Each table from its kind file (all rows of the build, so a name it lacks
    // is not in the table); a kind without a file asks the database as before.
    const kinds = Object.keys(selects) as CodexKind[];
    const perKind = await Promise.all(
      kinds.map(async (kind): Promise<Record<string, unknown>[]> => {
        const fromFile = await this.snapshotByName(build.id, kind, names, ['name']);
        if (fromFile && fromFile.rest.length === 0) {
          return [...fromFile.records.values()].map((r) => ({ ...r, name: r[`${PAYLOAD_ALIAS}name`] ?? null }));
        }
        const { data, error } = await this.sb.client
          .from(CODEX_ENTITY_TABLES[kind])
          .select(selects[kind]!)
          .eq('build_id', build.id)
          .in('class_name', names);
        if (error) throw error;
        return (data ?? []) as unknown as Record<string, unknown>[];
      }),
    );
    // Merged in table order, so "first owner wins" does not depend on which answer lands first.
    kinds.forEach((kind, i) => {
      for (const r of perKind[i]) {
        const cn = r['class_name'] as string;
        if (out.has(cn)) continue;
        out.set(cn, {
          kind,
          className: cn,
          nameLocalized: (r['name_localized'] as string | null) ?? null,
          name: (r['name'] as LocalizedText | null) ?? null,
          manufacturerCode: (r['manufacturer_code'] as string | null) ?? null,
          size: (r['size'] as number | null) ?? null,
          grade: (r['grade'] as string | null) ?? null,
          ...(kind === 'ship' && r['guid'] ? { guid: r['guid'] as string } : {}),
        });
      }
    });
    return out;
  }

  /**
   * Batch-fetch full payloads for a set of class names across the mountable
   * entity tables (weapon/component/item) — the hangar's loadout-stats input.
   * First table that owns a class name wins (mirrors resolveEntities).
   * `buildId` reads another build than the current one (patch comparison).
   */
  async getEntityPayloads(
    classNames: string[],
    report?: FetchReport,
    buildId?: string,
  ): Promise<Map<string, { kind: CodexKind; payload: unknown }>> {
    const out = new Map<string, { kind: CodexKind; payload: unknown }>();
    const build = buildId ? { id: buildId } : await this.loadCurrentBuild();
    const names = Array.from(new Set(classNames.filter(Boolean)));
    if (!build || names.length === 0) return out;

    // PostgREST sends `.in(...)` in the GET query string — an unchunked list
    // of thousands of class names (e.g. the whole-fleet rank cohort) blows
    // past the URI limit and the request fails outright. Chunk to keep every
    // request well under that limit, and log (never silently swallow) a
    // chunk failure so callers can tell a partial result from a complete one.
    // At most PAYLOAD_READS_IN_FLIGHT at once — see there. The answers are
    // collected per table and merged in table order afterwards, so "first
    // table that owns a class name wins" holds however the reads interleave.
    const kinds = ['weapon', 'component', 'item'] as CodexKind[];
    const byKind = new Map<CodexKind, Record<string, unknown>[]>(kinds.map((k) => [k, []]));
    const reads = kinds.flatMap((kind) => chunk(names, 200).map((slice) => ({ kind, slice })));
    await forEachLimited(reads, PAYLOAD_READS_IN_FLIGHT, async ({ kind, slice }) => {
      const { data, error } = await this.sb.client
        .from(CODEX_ENTITY_TABLES[kind])
        .select('class_name, payload')
        .eq('build_id', build.id)
        .in('class_name', slice);
      if (error || !data) {
        logWarn('codex', 'getEntityPayloads chunk failed', { kind, error });
        if (report) report.failed++;
        return;
      }
      byKind.get(kind)!.push(...(data as unknown as Record<string, unknown>[]));
    });
    for (const kind of kinds) {
      for (const r of byKind.get(kind)!) {
        const cn = r['class_name'] as string;
        if (!out.has(cn)) out.set(cn, { kind, payload: r['payload'] });
      }
    }
    return out;
  }

  /**
   * Batch-fetch ammunition payloads by class name — the `AmmoParams` class the
   * weapon payload names in `weaponParams.ammoClassName` (extractor schema 6),
   * or the `<weaponClass>_AMMO` convention on older builds; see
   * `ammoClassNameFor`. Missing names simply don't come back; the caller
   * renders no projectile stats for those.
   */
  async getAmmoPayloads(classNames: string[], report?: FetchReport, buildId?: string): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>();
    const build = buildId ? { id: buildId } : await this.loadCurrentBuild();
    const names = Array.from(new Set(classNames.filter(Boolean)));
    if (!build || names.length === 0) return out;
    await forEachLimited(chunk(names, 200), PAYLOAD_READS_IN_FLIGHT, async (slice) => {
      const { data, error } = await this.sb.client
        .from('codex_ammunition')
        .select('class_name, payload')
        .eq('build_id', build.id)
        .in('class_name', slice);
      if (error || !data) {
        logWarn('codex', 'getAmmoPayloads chunk failed', { error });
        if (report) report.failed++;
        return;
      }
      for (const r of data as unknown as Record<string, unknown>[]) {
        out.set(r['class_name'] as string, r['payload']);
      }
    });
    return out;
  }

  /**
   * The headline number of each ship component for the landing's loadout
   * callouts (#884): shield HP, quantum drive speed (m/s), power segments,
   * cooling rate. PostgREST picks them out of the payload server-side, so a
   * ship plus its class cohort costs a few bytes per component instead of the
   * full ~10 kB payload. A field the component does not have comes back null;
   * a failed chunk is logged and simply missing from the map.
   */
  async getComponentKeyStats(classNames: string[]): Promise<Map<string, ComponentKeyStats>> {
    const out = new Map<string, ComponentKeyStats>();
    const build = await this.loadCurrentBuild();
    const names = Array.from(new Set(classNames.filter(Boolean)));
    if (!build || names.length === 0) return out;
    // Keys with a dot are literal payload keys, not paths: quoted for PostgREST.
    const select =
      'class_name,' +
      'shield:payload->stats->SCItemShieldGeneratorParams->MaxShieldHealth,' +
      'quantum:payload->stats->SCItemQuantumDriveParams->"params.driveSpeed",' +
      'power:payload->stats->ItemResourceComponentParams->"online.power.generateSegments",' +
      'cooling:payload->stats->ItemResourceComponentParams->"online.coolant.generate"';
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    // component-rank.json carries payload->stats: the same four values, picked here instead of by PostgREST.
    const fromFile = await this.snapshotByName(build.id, 'component', names, ['stats']);
    if (fromFile) {
      const at = (o: unknown, k: string): unknown =>
        o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>)[k] : null;
      for (const [cn, r] of fromFile.records) {
        const stats = r[`${PAYLOAD_ALIAS}stats`];
        const resource = at(stats, 'ItemResourceComponentParams');
        out.set(cn, {
          shield: num(at(at(stats, 'SCItemShieldGeneratorParams'), 'MaxShieldHealth')),
          quantum: num(at(at(stats, 'SCItemQuantumDriveParams'), 'params.driveSpeed')),
          power: num(at(resource, 'online.power.generateSegments')),
          cooling: num(at(resource, 'online.coolant.generate')),
        });
      }
    }
    const rest = fromFile ? fromFile.rest : names;
    await forEachLimited(chunk(rest, 200), PAYLOAD_READS_IN_FLIGHT, async (slice) => {
      const { data, error } = await this.sb.client
        .from('codex_components')
        .select(select)
        .eq('build_id', build.id)
        .in('class_name', slice);
      if (error || !data) {
        logWarn('codex', 'getComponentKeyStats chunk failed', { error });
        return;
      }
      for (const r of data as unknown as Record<string, unknown>[]) {
        out.set(r['class_name'] as string, {
          shield: num(r['shield']),
          quantum: num(r['quantum']),
          power: num(r['power']),
          cooling: num(r['cooling']),
        });
      }
    });
    return out;
  }

  /**
   * Hangar dashboard cards: codex ship rows (promoted columns + payload) for
   * a set of class names in the current build. Map keyed by class_name.
   */
  async getShipsByClassNames(
    classNames: string[],
    payload: ListPayload = 'card',
  ): Promise<Map<string, CodexListRow>> {
    const out = new Map<string, CodexListRow>();
    const build = await this.loadCurrentBuild();
    const names = Array.from(new Set(classNames.filter(Boolean)));
    if (!build || names.length === 0) return out;
    const keys = payloadKeysOf(payload);
    const fromFile = keys ? await this.snapshotByName(build.id, 'ship', names, keys) : null;
    if (fromFile && fromFile.rest.length === 0) {
      for (const [cn, r] of fromFile.records) out.set(cn, mapListRow('ship', r));
      return out;
    }
    const { data, error } = await this.sb.client
      .from('codex_ships')
      .select(listSelect('ship', payload))
      .eq('build_id', build.id)
      .in('class_name', names);
    if (error || !data) return out;
    for (const r of (data ?? []) as unknown[]) {
      const row = mapListRow('ship', r as Record<string, unknown>);
      out.set(row.classNameSlug, row);
    }
    return out;
  }

  /**
   * Poly-entity Codex search: query EVERY kind (not ships-only) with the same
   * trigram-backed `.or(ilike)` list search, merge the rows into scope-tinted
   * cross-entity hits, and rank them deterministically (see codex-poly-search).
   * Zero model calls — server-ranked from our own data. A kind that errors is
   * skipped rather than failing the whole search.
   *
   * The build is not the whole truth about ships, so the RSI announcement feed
   * is searched as an eighth source (admin feedback 7b91c5ae: "Arrastra" is a
   * concept hull, present in the upcoming feed and in no `codex_ships` row, and
   * the terminal answered with nothing at all). Those hits carry the `upcoming`
   * pseudo-kind and are tinted + badged apart from anything you can fly today.
   */
  async searchAll(query: string, perKindLimit = 6, attrs: SearchAllFilters = {}): Promise<PolySearchResult> {
    const q = query.trim();
    const hasAttrs = attrs.size != null || !!attrs.grade;
    const totals: Partial<Record<PolyHitKind, number>> = {};
    const distinct: Partial<Record<PolyHitKind, number>> = {};
    const read: Partial<Record<PolyHitKind, number>> = {};
    if (!q && !hasAttrs) return { hits: [], totals };
    const facets = { size: {} as Record<string, number>, grade: {} as Record<string, number> };
    const failed: PolyHitKind[] = [];
    let failure: unknown;
    const fail = (kind: PolyHitKind, err: unknown): PolySearchHit[] => {
      failed.push(kind);
      failure ??= err;
      return [];
    };
    const sources: Promise<PolySearchHit[]>[] = CODEX_KINDS.map(async (kind) => {
      // size lives on weapon/component/item/ammunition rows, grade on the first three:
      // a kind without the column cannot satisfy the filter, so it is not asked.
      if ((attrs.size != null && !SIZE_KINDS.has(kind)) || (attrs.grade && !GRADE_KINDS.has(kind))) return [];
      try {
        // Over-fetch: the server orders alphabetically, so the best match of a
        // short term ("p4", "ar") can sit behind `perKindLimit` weaker ones.
        // Rank first, then keep the top `perKindLimit` of each kind.
        const res = await this.listByKind(kind, {
          search: q || undefined,
          // Items a player cannot use stay out unless the reader opted in (package C).
          ...(kind === 'item' && !this.prefs.showNonUsable() ? { attachTypeIn: [...USABLE_ITEM_ATTACH_TYPES] } : {}),
          ...(attrs.size != null ? { size: attrs.size } : {}),
          ...(attrs.grade ? { grade: attrs.grade } : {}),
          limit: perKindLimit * SEARCH_OVERFETCH,
        });
        for (const r of res.rows) {
          if (r.size != null) facets.size[String(r.size)] = (facets.size[String(r.size)] ?? 0) + 1;
          if (r.grade) facets.grade[r.grade.toUpperCase()] = (facets.grade[r.grade.toUpperCase()] ?? 0) + 1;
        }
        // The server count is what "all N in the index" promises — the index
        // runs the very same list query.
        totals[kind] = res.count;
        const cards = dedupePolyHits(rankPolyHits(q, res.rows.map((r) => toPolyHit(kind, r))));
        // What the group header counts: cards, not the variants folded into them.
        distinct[kind] = cards.length;
        read[kind] = res.rows.length;
        return cards.slice(0, perKindLimit);
      } catch (err) {
        return fail(kind, err);
      }
    });
    if (!hasAttrs) sources.push(
      (async () => {
        try {
          const ships = await this.upcoming.searchShips(q, UPCOMING_SEARCH_ALL);
          totals[UPCOMING_HIT_KIND] = ships.length;
          return ships.slice(0, perKindLimit).map(toUpcomingHit);
        } catch (err) {
          return fail(UPCOMING_HIT_KIND, err);
        }
      })(),
    );
    const results = await Promise.all(sources);
    // Nothing answered: an outage, not an empty archive — the caller shows an error with retry.
    if (failed.length === sources.length) throw failure;
    const hits = usableFirst(rankPolyHits(q, results.flat()));
    return failed.length ? { hits, totals, distinct, read, facets, failed, failure } : { hits, totals, distinct, read, facets };
  }

  /**
   * The most recent LIVE codex builds, newest first (current build is index 0).
   * ingest-catalog never prunes old builds, so the two newest are the current +
   * previous patch — the free basis for the inline patch-diff. Best-effort: any
   * error yields an empty list (no diff, no thrown error).
   */
  async recentLiveBuilds(limit = 2): Promise<CodexBuild[]> {
    try {
      const { data, error } = await this.sb.client
        .from('codex_builds')
        .select(
          'id, channel, patch_version, build_number, schema_version, quality_score, tool_version, entity_counts, is_current, extracted_at',
        )
        .eq('channel', 'LIVE')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error || !data) return [];
      return (data as Record<string, unknown>[]).map(mapBuild);
    } catch {
      return [];
    }
  }

  /**
   * Same read as {@link recentLiveBuilds}, but a failure throws — for the patch
   * timeline, where "no other patches" and "could not load" must differ. The
   * diff keeps the best-effort variant above.
   */
  private async recentLiveBuildsOrThrow(limit: number): Promise<CodexBuild[]> {
    // finalized_at filter follows with fix/d02-finalized-filter
    const { data, error } = await this.sb.client
      .from('codex_builds')
      .select(
        'id, channel, patch_version, build_number, schema_version, quality_score, tool_version, entity_counts, is_current, extracted_at',
      )
      .eq('channel', 'LIVE')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return ((data ?? []) as Record<string, unknown>[]).map(mapBuild);
  }

  /**
   * Inline patch-diff for the user's owned fleet: for each ship class name, the
   * numeric deltas between the two most recent LIVE builds (green = better, red
   * = worse — see codex-build-diff). Degrades gracefully: fewer than two
   * retained builds, or no comparable movement, yields an empty map — the fleet
   * simply renders no deltas, never an error. Keyed by class_name.
   */
  async ownedFleetDeltas(classNames: string[]): Promise<Map<string, ShipStatDelta[]>> {
    const out = new Map<string, ShipStatDelta[]>();
    const names = Array.from(new Set(classNames.filter(Boolean)));
    if (names.length === 0) return out;
    // The patch's baseline, not a same-patch rebuild (codex-diff-pair.ts).
    const pair = diffPair(await this.recentLiveBuilds(DIFF_LOOKBACK));
    if (!pair) return out; // need a previous build to diff against
    const [current, previous] = pair;
    const [curRows, prevRows] = await Promise.all([
      this.shipRowsForBuild(current.id, names),
      this.shipRowsForBuild(previous.id, names),
    ]);
    for (const [cn, cur] of curRows) {
      const prev = prevRows.get(cn);
      if (!prev) continue;
      const deltas = computeShipRowDeltas(cur, prev);
      if (deltas.length) out.set(cn, deltas);
    }
    return out;
  }

  /** Ship list rows for an ARBITRARY build id (the diff needs both builds). */
  private async shipRowsForBuild(
    buildId: string,
    classNames: string[],
  ): Promise<Map<string, CodexListRow>> {
    const out = new Map<string, CodexListRow>();
    const { data, error } = await this.sb.client
      .from('codex_ships')
      .select(listSelect('ship', ['flight']))
      .eq('build_id', buildId)
      .in('class_name', classNames);
    if (error || !data) return out;
    for (const r of (data ?? []) as unknown[]) {
      const row = mapListRow('ship', r as Record<string, unknown>);
      out.set(row.classNameSlug, row);
    }
    return out;
  }

  /** {@link getMissileCohort}'s answer, per build. A failed read is not kept. */
  private missileCohort: { buildId: string; records: MissileRecord[] } | null = null;

  /**
   * Every missile, torpedo and rocket of the current build with the values the
   * comparison needs — payload for the numbers, silhouette for the measurements.
   * Nameless records (test articles, an outpost's AA round) are no peers. A
   * missing silhouette only leaves that record's measurements absent.
   */
  async getMissileCohort(): Promise<MissileRecord[]> {
    const build = await this.loadCurrentBuild();
    if (!build) return [];
    if (this.missileCohort?.buildId === build.id) return this.missileCohort.records;
    const rows =
      (await this.fromSnapshot('missile cohort', async () => {
        const snap = await this.snapshotFile(build.id, 'missile');
        return snap && missileRowsFromSnapshot(snap);
      })) ?? (await this.missileRowsFromDb(build.id));
    const silhouettes = await this.silhouettes('item', rows.map((row) => String(row['class_name'])));
    const records = rows.map((row) =>
      missileRecordOf(row, row['payload'], silhouettes.get(String(row['class_name']))),
    );
    this.missileCohort = { buildId: build.id, records };
    return records;
  }

  /** The database path of {@link getMissileCohort}'s rows, unchanged. */
  private async missileRowsFromDb(buildId: string): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.sb.client
      .from(CODEX_ENTITY_TABLES.item)
      .select('class_name, name_localized, sub_type, size, attach_type, payload')
      .eq('build_id', buildId)
      .eq('attach_type', 'Missile')
      .not('name_localized', 'is', null);
    if (error) throw error;
    return (data ?? []) as unknown as Record<string, unknown>[];
  }

  /** {@link getItemRankCohort}'s answers, per build and comparison kind. A failed read is not kept. */
  private itemRankCohorts = new Map<string, ItemRankRecord[]>();

  /**
   * The peers of one weapon or component for the Holotisch rail graphs: every un-varianted, named record of the
   * same comparison kind (all ship weapons; one component type) of the current build, reduced to the few payload
   * slices the graphs read, so the answer stays small.
   */
  async getItemRankCohort(kind: ItemRankKind): Promise<ItemRankRecord[]> {
    const build = await this.loadCurrentBuild();
    if (!build) return [];
    const key = `${build.id}:${kind}`;
    const cached = this.itemRankCohorts.get(key);
    if (cached) return cached;
    const entity = kind === 'weapon' ? 'weapon' : 'component';
    const rows =
      (await this.fromSnapshot('item rank cohort', async () => {
        const snap = await this.snapshotFile(build.id, kind === 'weapon' ? 'weapon-rank' : 'component-rank');
        return snap && itemRankRowsFromSnapshot(snap, kind);
      })) ?? (await this.itemRankRowsFromDb(build.id, kind));
    const records = rows
      .map((row) =>
        itemRankRecordOf(entity, row, kind === 'weapon' ? { weaponParams: row['wp'] } : { kind: row['ck'], stats: row['stats'] }),
      )
      .filter((r): r is ItemRankRecord => r !== null);
    this.itemRankCohorts.set(key, records);
    return records;
  }

  /** The database path of {@link getItemRankCohort}'s rows, unchanged. */
  private async itemRankRowsFromDb(buildId: string, kind: ItemRankKind): Promise<Record<string, unknown>[]> {
    const entity = kind === 'weapon' ? 'weapon' : 'component';
    const columns =
      kind === 'weapon'
        ? 'class_name, name_localized, sub_type, size, wp:payload->weaponParams'
        : 'class_name, name_localized, sub_type, size, ck:payload->>kind, stats:payload->stats';
    const query = this.sb.client
      .from(CODEX_ENTITY_TABLES[entity])
      .select(columns)
      .eq('build_id', buildId)
      .not('name_localized', 'is', null)
      .eq('is_variant', false)
      .not('name_localized', 'like', '!*');
    const { data, error } = await (kind === 'weapon' ? query : query.eq('payload->>kind', kind));
    if (error) throw error;
    return (data ?? []) as unknown as Record<string, unknown>[];
  }

  /**
   * The "Einordnung" cohort (MASTER §3): every buyable ship of the current
   * build, reduced to `{className, sizeClass, career, sheet}` from its STOCK
   * loadout — the shape `rankShip()` (codex-rank.ts) compares against. Cached
   * per build id (the scope itself is filtered client-side by `filterCohort`,
   * so one fetch serves all three scopes) via `cohortCacheKey`/
   * `readCohortCache`/`writeCohortCache`.
   *
   * The schema carries NO ship size class — `sizeClass` is always `null` here,
   * which is exactly what makes `rankShip()` degrade the "same size class"
   * scope to `codex.rank.disabled.noData` rather than a cohort of one.
   */
  /** Ships scored per tick before the event loop gets a turn back. */
  async getRankCohort(): Promise<RankShipInput[]> {
    const build = await this.loadCurrentBuild();
    if (!build) return [];
    const key = cohortCacheKey(build.id, 'all');
    const cached = readCohortCache(key);
    if (cached) return cached.length > 0 && !cached.some((s) => 'name' in s) ? this.backfillCohortNames(key, build.id, cached) : cached;

    const rows = await this.allShipRows();
    if (rows.length === 0) return [];

    // One batched pass: every class name referenced by any ship's stock
    // loadout (top-level mounts + their direct sub-slots, e.g. a gun seated
    // in a gimbal), resolved in the SAME two queries the ship page itself
    // uses — never one round-trip per ship.
    const allClassNames = new Set<string>();
    for (const row of rows) {
      const payload = row.payload as ShipPayload | undefined;
      for (const cn of stockLoadoutClassNames(payload?.defaultLoadout ?? [])) allClassNames.add(cn);
    }
    const names = [...allClassNames];

    // The parts from the build's rank-parts file when it is published: the
    // database path below reads the FULL payload of every part (116 requests,
    // 26.5 MB on a cold browser, LIVE 4.10.3). The file carries slices, and
    // its payloads throw SnapshotCut on any read outside them and count it —
    // then the file is declined as a whole and the database answers, exactly
    // as before. The count covers a throw some try/catch on the way swallowed;
    // any other error of the file path leaves the decision to the database
    // path too, which reports its own.
    let ships: RankShipInput[] | null = null;
    const fromFile = await this.cohortPartsFromFile(build.id, names);
    if (fromFile) {
      const cutsBefore = fromFile.cutReads();
      try {
        const scored = await this.scoreCohort(rows, fromFile, build.schemaVersion);
        if (fromFile.cutReads() !== cutsBefore) throw new SnapshotCut('a read that was caught on the way');
        ships = scored;
      } catch (err) {
        if (!this.snapshotFailures.has('rank parts cut')) {
          this.snapshotFailures.add('rank parts cut');
          logWarn('codex', 'rank parts file does not cover a read, using the database', { err });
        }
      }
    }
    ships ??= await this.scoreCohort(rows, await this.cohortPartsFromDb(names), build.schemaVersion);

    writeCohortCache(key, ships);
    return ships;
  }

  /**
   * The cohort's parts from `rank-parts.json`, or `null` to read the database
   * (not published, an older file without a key the cohort reads, outage). A
   * class name the file neither holds nor lists as absent — it knows the names
   * the stock loadouts held when it was published — is the one read the
   * database still answers.
   */
  private cohortPartsFromFile(buildId: string, names: readonly string[]): Promise<(CohortParts & Pick<RankParts, 'cutReads'>) | null> {
    return this.fromSnapshot('rank parts', async () => {
      const file = await this.listSnapshots.rankParts(buildId);
      if (!file) return null;
      const payloads = new Map<string, { kind: CodexKind; payload: unknown }>();
      const rest: string[] = [];
      for (const cn of names) {
        const hit = file.entities.get(cn);
        if (hit) payloads.set(cn, hit);
        else if (!file.absent.has(cn)) rest.push(cn);
      }
      if (rest.length > 0) {
        const report: FetchReport = { failed: 0 };
        const extra = await this.getEntityPayloads(rest, report);
        // The database path retries and reports an incomplete read.
        if (report.failed > 0) return null;
        for (const [cn, hit] of extra) payloads.set(cn, hit);
      }
      // The file holds every ammunition row of the build: a name it lacks does not exist.
      const ammo = new Map<string, unknown>();
      for (const cn of names) {
        const shot = ammoClassNameFor(cn, payloads.get(cn)?.payload);
        const hit = shot ? file.ammo.get(shot) : undefined;
        if (shot && hit !== undefined) ammo.set(shot, hit);
      }
      return { payloads, ammo, cutReads: file.cutReads };
    });
  }

  /** The database path of the cohort's parts, unchanged: the full payload of every part. */
  private async cohortPartsFromDb(names: string[]): Promise<CohortParts> {
    // A failed chunk (a statement timeout under the fleet-wide read) leaves a
    // HOLE in the cohort: its ships score with empty sheets and every
    // percentile is quietly wrong — and the cache used to keep that
    // hole for the whole build ("Einordnung" empty on every later load).
    // One retry; still incomplete = an error the page can offer a retry for,
    // never a cached half-fleet.
    let report: FetchReport = { failed: 0 };
    let payloads = await this.getEntityPayloads(names, report);
    if (report.failed > 0) {
      report = { failed: 0 };
      payloads = await this.getEntityPayloads(names, report);
    }
    const ammoNames = names
      .map((cn) => ammoClassNameFor(cn, payloads.get(cn)?.payload))
      .filter((cn): cn is string => !!cn);
    const ammo = await this.getAmmoPayloads(ammoNames, report);
    if (report.failed > 0) throw new Error(`rank cohort incomplete: ${report.failed} payload chunk(s) failed`);
    return { payloads, ammo };
  }

  /** Every ship row scored from its stock loadout over `parts`. */
  private async scoreCohort(
    rows: readonly CodexListRow[],
    { payloads, ammo }: CohortParts,
    schemaVersion: number | null | undefined,
  ): Promise<RankShipInput[]> {
    // Resolving + scoring the WHOLE fleet is far too much work for one tick:
    // measured live on 2026-09-05, 353 ships wedged the renderer for ~45 s and
    // the tab stopped answering at all. So we hand the event loop back every
    // COHORT_SLICE_MS of work — the page keeps painting and stays interactive while
    // the ranking fills in behind it (the card shows its loading state). A time
    // budget, not a ship count: 25 ships per step took 40–57 ms (Wave 2d trace of
    // the ship detail), each step a dropped frame under an opening picker.
    const ships: RankShipInput[] = [];
    let sliceStart = performance.now();
    for (let i = 0; i < rows.length; i++) {
      {
        const row = rows[i];
        const payload = row.payload as ShipPayload | undefined;
        ships.push({
          className: row.classNameSlug,
          name: cleanLocaleValue(row.nameLocalized) || null,
          sizeClass: null, // schema gap — see the header comment.
          career: resolveCareerLabel(payload?.career ?? null),
          role: row.role?.trim() || null,
          // The dock's default deal, as on the ship's own page: an untouched ship equals its row here.
          sheet: defaultRankSheet(this.cohortOccupantsFor(payload?.defaultLoadout ?? [], payloads, ammo), this.cohortShipInput(payload), schemaVersion),
        });
      }
      if (i + 1 < rows.length && performance.now() - sliceStart >= COHORT_SLICE_MS) {
        await yieldToEventLoop();
        sliceStart = performance.now();
      }
    }
    return ships;
  }

  /** A cohort cached before it carried display names gets them from ONE light
   * read (class name + name only) instead of a full re-score; a failed read
   * simply keeps the cached cohort as it was. */
  private async backfillCohortNames(key: string, buildId: string, cached: RankShipInput[]): Promise<RankShipInput[]> {
    const fromFile = await this.fromSnapshot('cohort names', async () => {
      const snap = await this.snapshotOf(buildId, 'ship', 'none');
      if (!snap) return null;
      const cn = snap.col.get('class_name')!;
      const nl = snap.col.get('name_localized')!;
      const names = new Map(snap.rows.map((r) => [r[cn] as string, cleanLocaleValue((r[nl] as string | null) ?? null) || null] as const));
      return cached.map((s) => ({ ...s, name: names.get(s.className) ?? null }));
    });
    if (fromFile) {
      writeCohortCache(key, fromFile);
      return fromFile;
    }
    try {
      const { data, error } = await this.sb.client
        .from('codex_ships')
        .select('class_name, name_localized')
        .eq('build_id', buildId);
      if (error || !data) return cached;
      const names = new Map(
        (data as { class_name: string; name_localized: string | null }[]).map((r) => [r.class_name, cleanLocaleValue(r.name_localized) || null] as const),
      );
      const named = cached.map((s) => ({ ...s, name: names.get(s.className) ?? null }));
      writeCohortCache(key, named);
      return named;
    } catch {
      return cached;
    }
  }

  /** Every buyable ship row of the current build, unpaginated (the cohort
   * needs the whole fleet, not a browse page). */
  private async allShipRows(): Promise<CodexListRow[]> {
    // The whole cohort from the one ship-rank file when the build has it.
    const build = await this.loadCurrentBuild();
    if (build) {
      const whole = await this.snapshotList('ship', build.id, { payload: RANK_PAYLOAD_KEYS }, Number.MAX_SAFE_INTEGER, 0);
      if (whole) return whole.rows;
    }
    const out: CodexListRow[] = [];
    let offset = 0;
    const limit = 200;
    for (;;) {
      const { rows, count } = await this.listByKind('ship', { limit, offset, payload: RANK_PAYLOAD_KEYS });
      out.push(...rows);
      offset += limit;
      if (rows.length < limit || out.length >= (count ?? out.length)) break;
    }
    return out;
  }

  /** Resolved occupants for one ship's stock loadout, read as the ship page reads its own. */
  private cohortOccupantsFor(
    entries: readonly LoadoutEntry[],
    payloads: Map<string, { kind: CodexKind; payload: unknown }>,
    ammo: Map<string, unknown>,
  ): SummaryOccupant[] {
    return stockOccupants(entries, payloads, ammo);
  }

  private cohortShipInput(payload: ShipPayload | undefined): KpiShipInput | null {
    if (!payload) return null;
    return {
      flight: payload.flight ?? null,
      hull: payload.hull ?? null,
      armorHp: payload.armorHp ?? null,
      cargoScu: payload.cargoScu ?? null,
      fuelQuantum: payload.fuel?.quantum ?? null,
      stats: payload.stats ?? null,
    };
  }

  /**
   * "Passende Schiffe": the ships of the current build whose ports (incl. the
   * seats inside turrets / gimbals) take this weapon / component / item —
   * its attach type + size from the promoted columns, then the precomputed
   * `codex_ships_fitting` RPC. Null when the item is unknown or has no type.
   */
  async shipsFittingItem(className: string): Promise<{ classNames: string[]; name: string | null } | null> {
    const build = await this.loadCurrentBuild();
    const seed = build ? await this.fitIdentity(className) : null;
    if (!build || !seed?.attachType) return null;
    const { data, error } = await this.sb.client.rpc('codex_ships_fitting', {
      p_build_id: build.id,
      p_type: seed.attachType,
      p_size: seed.size,
    });
    if (error) throw error;
    return { classNames: ((data ?? []) as { class_name: string }[]).map((r) => r.class_name), name: seed.name };
  }

  /**
   * What a mountable piece is, from the promoted columns only (no payload):
   * kind, attach type, size, name. Weapons first, then components, then items
   * (first table that owns the class name wins). Null when unknown.
   */
  async fitIdentity(className: string): Promise<FitIdentity | null> {
    const build = await this.loadCurrentBuild();
    if (!build || !className) return null;
    for (const kind of ['weapon', 'component', 'item'] as const) {
      const { data, error } = await this.sb.client
        .from(CODEX_ENTITY_TABLES[kind])
        .select('attach_type, size, name_localized')
        .eq('build_id', build.id)
        .eq('class_name', className)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const r = data as { attach_type: string | null; size: number | null; name_localized: string | null };
        return { kind, attachType: r.attach_type, size: r.size, name: r.name_localized };
      }
    }
    return null;
  }

  /** "Passende Waffen": weapons of the current build that fire this ammunition class. */
  async weaponsForAmmo(ammoClassName: string): Promise<string[]> {
    const build = await this.loadCurrentBuild();
    if (!build || !ammoClassName) return [];
    const { data, error } = await this.sb.client.rpc('codex_weapons_for_ammo', {
      p_build_id: build.id,
      p_ammo: ammoClassName,
    });
    if (error) throw error;
    return ((data ?? []) as { class_name: string }[]).map((r) => r.class_name);
  }

  /**
   * Resolve which buyable weapons/components/items fit a hardpoint, via the
   * codex_compatible_items RPC (matches the port's accepted `types` + size
   * range against each item's attach_type + size). Empty `types` ⇒ no result.
   */
  async getCompatibleItems(port: PortQuery): Promise<CompatibleItem[]> {
    const build = await this.loadCurrentBuild();
    if (!build || !port.types?.length) return [];
    const { data, error } = await this.sb.client.rpc('codex_compatible_items', {
      p_build_id: build.id,
      p_types: port.types,
      p_min: port.minSize,
      p_max: port.maxSize,
    });
    if (error) throw error;
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      kind: r['kind'] as CodexKind,
      classNameSlug: r['class_name'] as string,
    ...('guid' in r ? { guid: (r['guid'] as string | null) ?? null } : {}),
      nameLocalized: (r['name_localized'] as string | null) ?? null,
      manufacturerCode: (r['manufacturer_code'] as string | null) ?? null,
      size: (r['size'] as number | null) ?? null,
      subType: (r['sub_type'] as string | null) ?? null,
      grade: (r['grade'] as string | null) ?? null,
    }));
  }

  /**
   * Resolve raw global.ini @-keys (roles, port labels, …) to their localized
   * value in the current build. The leading `@` is stripped to match the
   * stored key form. Returns a key→value map keyed by the ORIGINAL input string.
   *
   * Source: the build's shards in R2 (CodexLocaleShards, since 2026-10-03).
   * Only while a build has no R2 index — an older build not yet moved by
   * scripts/codex-locale-to-r2.mjs — the strings come from codex_locale_strings.
   *
   * The key list travels in the URL as PostgREST's `key=in.(…)`, so it is sent
   * in batches (see LOCALE_KEY_URL_BUDGET) rather than one request — /codex/
   * keybinds asks for ~1 250 keys at once, which overran the edge's request-line
   * limit and 400'd on every load. Batches run concurrently, so the extra
   * requests cost roughly one round-trip on HTTP/2.
   */
  async resolveLocaleKeys(keys: string[], lang: Lang): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const build = await this.loadCurrentBuild();
    const wanted = keys.filter((k) => k && k.startsWith('@'));
    if (!build || wanted.length === 0) return out;
    const norm = new Map(wanted.map((k) => [k.slice(1), k])); // stripped -> original

    const fromR2 = await this.localeShards.resolve(build.id, lang, [...norm.keys()]);
    if (fromR2) {
      for (const [key, value] of fromR2) {
        const original = norm.get(key);
        if (original) out.set(original, value);
      }
      return out;
    }

    const batches = await Promise.all(
      batchLocaleKeys([...norm.keys()]).map((batch) =>
        this.sb.client
          .from('codex_locale_strings')
          .select('key, value')
          .eq('build_id', build.id)
          .eq('lang', lang)
          .in('key', batch),
      ),
    );
    for (const { data, error } of batches) {
      // Localization is a nice-to-have — never block the view. A batch that
      // fails just leaves its keys unresolved; the caller falls back to English
      // or to the raw key.
      if (error) continue;
      for (const r of (data ?? []) as { key: string; value: string }[]) {
        const original = norm.get(r.key);
        if (original) out.set(original, r.value);
      }
    }
    return out;
  }

  /**
   * All default keybindings for the current build, in document order (the
   * global `sort` reproduces the profile's actionmap → action order, so callers
   * can group consecutive rows by `actionmap`). Labels stay as @-keys — resolve
   * them in a batch via resolveLocaleKeys. Empty array when no build is live.
   */
  async listKeybinds(): Promise<CodexKeybind[]> {
    const build = await this.buildOrThrow();
    if (!build) return [];
    const rows: Record<string, unknown>[] = [];
    for (let page = 0; page < KEYBIND_MAX_PAGES; page++) {
      const from = page * KEYBIND_PAGE_SIZE;
      const { data, error } = await this.sb.client
        .from('codex_keybinds')
        .select(
          'actionmap, action_name, label_key, description_key, category_label_key, ' +
            'activation_mode, binding_keyboard, binding_mouse, binding_gamepad, binding_joystick, sort',
        )
        .eq('build_id', build.id)
        // `sort` is the extractor's global document-order counter and unique
        // within a build, so it is already a total order; `action_name` only
        // guards against a future extractor emitting ties, which would let
        // paging repeat or skip rows.
        .order('sort', { ascending: true })
        .order('action_name', { ascending: true })
        .range(from, from + KEYBIND_PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const batch = (data ?? []) as unknown as Record<string, unknown>[];
      rows.push(...batch);
      if (batch.length < KEYBIND_PAGE_SIZE) break;
    }
    return rows.map((r) => ({
      actionmap: (r['actionmap'] as string) ?? '',
      actionName: (r['action_name'] as string) ?? '',
      labelKey: (r['label_key'] as string | null) ?? null,
      descriptionKey: (r['description_key'] as string | null) ?? null,
      categoryLabelKey: (r['category_label_key'] as string | null) ?? null,
      activationMode: (r['activation_mode'] as string | null) ?? null,
      bindings: {
        keyboard: (r['binding_keyboard'] as string | null) ?? null,
        mouse: (r['binding_mouse'] as string | null) ?? null,
        gamepad: (r['binding_gamepad'] as string | null) ?? null,
        joystick: (r['binding_joystick'] as string | null) ?? null,
      },
      sort: (r['sort'] as number | null) ?? 0,
    }));
  }

  /**
   * Public URL of a preview image (WebP) in the codex-previews storage bucket,
   * for the current build. `previewImage` is the bare filename from the entity
   * payload; returns null when the entity has no art.
   */
  previewUrl(previewImage: string | null | undefined): string | null {
    const build = this.build();
    if (!previewImage || !build) return null;
    return `${environment.supabase.url}/storage/v1/object/public/codex-previews/` +
      `${encodeURIComponent(build.buildNumber)}/${encodeURIComponent(previewImage)}`;
  }

  // ── compare tray ───────────────────────────────────────────────────────────
  static compareKey(kind: CodexKind, className: string): string {
    return `${kind}:${className}`;
  }

  isPinned(kind: CodexKind, className: string): boolean {
    return this._compare().includes(CodexService.compareKey(kind, className));
  }

  togglePin(kind: CodexKind, className: string): void {
    const key = CodexService.compareKey(kind, className);
    const cur = this._compare();
    if (cur.includes(key)) {
      this._compare.set(cur.filter((k) => k !== key));
      return;
    }
    // Like-for-like only: mixed kinds produce meaningless columns — refuse
    // and surface the tray's current kind so the UI can explain.
    const trayKind = cur.length > 0 ? (cur[0].slice(0, cur[0].indexOf(':')) as CodexKind) : null;
    if (trayKind && trayKind !== kind) {
      this._compareRejected.set(trayKind);
      return;
    }
    this._compareRejected.set(null);
    // Adding a 5th bumps the oldest pin (FIFO) instead of silently refusing.
    const next = cur.length >= CodexService.COMPARE_MAX ? cur.slice(1) : cur;
    this._compare.set([...next, key]);
    if (next.length === 1) this.analytics.track('codex:compare_start', { kind, count: 2 });
  }

  unpin(key: string): void {
    this._compare.set(this._compare().filter((k) => k !== key));
  }

  clearCompare(): void {
    this._compare.set([]);
    this._compareRejected.set(null);
  }

  // ── Blueprint-specific queries ─────────────────────────────────────────────

  /** Cached distinct categories, keyed by the build they were derived from. */
  private blueprintCategoryCache: { buildId: string; values: string[] } | null = null;
  private blueprintCategoryPromise: Promise<string[]> | null = null;

  /**
   * Distinct blueprint categories present in the current build, sorted.
   *
   * These are CIG's own bucket names and change between patches, so they MUST
   * come from the data — a hardcoded list silently filters everything to zero
   * the moment the extractor emits a bucket nobody predicted.
   *
   * PostgREST has no DISTINCT, so this pages the `category` column (one small
   * column, server max-rows is 1000) and dedupes client-side. Cached per build,
   * and single-flighted so a facet + list render can't double-fetch.
   */
  async blueprintCategories(): Promise<string[]> {
    const build = await this.loadCurrentBuild();
    if (!build) return [];
    if (this.blueprintCategoryCache?.buildId === build.id) {
      return this.blueprintCategoryCache.values;
    }
    if (this.blueprintCategoryPromise) return this.blueprintCategoryPromise;
    this.blueprintCategoryPromise = this.fetchBlueprintCategories(build.id).finally(() => {
      this.blueprintCategoryPromise = null;
    });
    return this.blueprintCategoryPromise;
  }

  private async fetchBlueprintCategories(buildId: string): Promise<string[]> {
    const fromFile = await this.fromSnapshot('blueprint categories', async () => {
      const snap = await this.snapshotFile(buildId, 'blueprint');
      return snap && distinctColumn(snap, 'category');
    });
    if (fromFile) {
      const values = fromFile.sort((a, b) => a.localeCompare(b));
      this.blueprintCategoryCache = { buildId, values };
      return values;
    }
    const seen = new Set<string>();
    for (let page = 0; page < CATEGORY_MAX_PAGES; page++) {
      const from = page * CATEGORY_PAGE_SIZE;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (this.sb.client as any)
        .from('codex_blueprints')
        .select('category')
        .eq('build_id', buildId)
        // Deterministic total order — paging without it can repeat/skip rows.
        .order('category', { ascending: true, nullsFirst: false })
        .order('class_name', { ascending: true })
        .range(from, from + CATEGORY_PAGE_SIZE - 1);
      if (error) throw error;
      const rows = (data ?? []) as { category: string | null }[];
      for (const r of rows) {
        if (r.category) seen.add(r.category);
      }
      if (rows.length < CATEGORY_PAGE_SIZE) break;
    }
    const values = [...seen].sort((a, b) => a.localeCompare(b));
    this.blueprintCategoryCache = { buildId, values };
    return values;
  }

  /**
   * Paged list of blueprints in the current build.
   * Fuzzy search runs over BOTH name_localized AND class_name (ilike, same
   * pattern as listByKind). Optional category facet.
   */
  async listBlueprints(filters: BlueprintListFilters = {}): Promise<BlueprintListResult> {
    const build = await this.buildOrThrow();
    if (!build) return { rows: [], count: 0 };

    const limit = filters.limit ?? PAGE_SIZE;
    const offset = filters.offset ?? 0;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let query = (this.sb.client as any)
      .from('codex_blueprints')
      .select('class_name, name_localized, category, tier, craft_time_seconds, dismantle_time_seconds, payload', { count: 'exact' })
      .eq('build_id', build.id);

    if (filters.category) {
      query = query.eq('category', filters.category);
    }

    if (filters.search) query = applySearchTokens(query, filters.search);

    query = query
      .order('name_localized', { ascending: true, nullsFirst: false })
      .order('class_name', { ascending: true })
      .range(offset, offset + limit - 1);

    const { data, count, error } = await query;
    if (error) throw error;

    const rows = ((data ?? []) as unknown[]).map((r) =>
      mapListRow('blueprint', r as Record<string, unknown>),
    );
    return { rows, count: count ?? rows.length };
  }

  /**
   * Detail for a single blueprint: row + ordered ingredients.
   * Ingredients are ordered by ingredient_index ascending (the extractor
   * preserves recipe order).
   */
  async getBlueprint(className: string): Promise<BlueprintDetail | null> {
    const build = await this.buildOrThrow();
    if (!build) return null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = this.sb.client as any;

    const [rowRes, ingredientsRes] = await Promise.all([
      sb
        .from('codex_blueprints')
        .select('*')
        .eq('build_id', build.id)
        .eq('class_name', className)
        .maybeSingle(),
      sb
        .from('codex_blueprint_ingredients')
        .select('*')
        .eq('build_id', build.id)
        .eq('blueprint_class_name', className)
        .order('ingredient_index', { ascending: true }),
    ]);

    if (rowRes.error) throw rowRes.error;
    if (!rowRes.data) return null;

    const row = rowRes.data as Record<string, unknown>;
    const ingredients = ((ingredientsRes.data ?? []) as unknown[]).map((i) =>
      mapIngredient(i as Record<string, unknown>),
    );

    return { classNameSlug: className, row, ingredients: withItemIngredients(ingredients, className, row['payload']) };
  }

  /**
   * Forward query: HOW is this item crafted? Resolves the blueprint that
   * PRODUCES `outputClassName` and returns it with its ordered ingredients.
   *
   * This is the complement of `blueprintsUsingIngredient` (which answers "what
   * can I build WITH this"). The FPS codex needs the forward direction — "which
   * materials does this helmet cost" — which is what issue #187 asks for.
   * Returns null when no blueprint produces the class (most catalog items are
   * not craftable).
   */
  async getCraftingRecipe(outputClassName: string): Promise<BlueprintDetail | null> {
    const build = await this.loadCurrentBuild();
    if (!build) return null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = this.sb.client as any;
    const { data, error } = await sb
      .from('codex_blueprints')
      .select('*')
      .eq('build_id', build.id)
      .eq('output_class_name', outputClassName)
      .order('tier', { ascending: true, nullsFirst: true })
      .limit(1);
    if (error || !data?.length) return null;

    const row = data[0] as Record<string, unknown>;
    const className = row['class_name'] as string;
    const { data: ingRows } = await sb
      .from('codex_blueprint_ingredients')
      .select('*')
      .eq('build_id', build.id)
      .eq('blueprint_class_name', className)
      .order('ingredient_index', { ascending: true });

    return {
      classNameSlug: className,
      row,
      ingredients: withItemIngredients(
        ((ingRows ?? []) as unknown[]).map((i) => mapIngredient(i as Record<string, unknown>)),
        className,
        row['payload'],
      ),
    };
  }

  /**
   * Reverse query: which blueprints use a given resource/item as an ingredient?
   * Used to surface a "used in N blueprints" panel on item detail pages.
   * Returns slim blueprint refs, ordered by name.
   */
  async blueprintsUsingIngredient(ingredientClassName: string): Promise<BlueprintRef[]> {
    const build = await this.loadCurrentBuild();
    if (!build) return [];

    // A common ore sits in hundreds of blueprints: the names go out in chunks (one list of them outgrows
    // the request line, and the whole panel stayed empty), the ingredient rows come in pages.
    const refs: BlueprintRef[] = [];
    try {
      const rows = await readAll<{ blueprint_class_name: string }>((from, to) =>
        this.sb.client
          .from('codex_blueprint_ingredients')
          .select('blueprint_class_name')
          .eq('build_id', build.id)
          .eq('ingredient_class_name', ingredientClassName)
          .order('blueprint_class_name')
          .order('ingredient_index')
          .range(from, to),
      );
      const names = [...new Set(rows.map((r) => r.blueprint_class_name))];
      for (let i = 0; i < names.length; i += BLUEPRINT_REF_CHUNK) {
        const { data, error } = await this.sb.client
          .from('codex_blueprints')
          .select('class_name, name_localized, tier, craft_time_seconds')
          .eq('build_id', build.id)
          .in('class_name', names.slice(i, i + BLUEPRINT_REF_CHUNK));
        if (error) throw error;
        for (const r of (data ?? []) as unknown as Record<string, unknown>[]) {
          refs.push({
            classNameSlug: r['class_name'] as string,
            nameLocalized: (r['name_localized'] as string | null) ?? null,
            tier: (r['tier'] as number | null) ?? null,
            craftTimeSec: (r['craft_time_seconds'] as number | null) ?? null,
          });
        }
      }
    } catch (error) {
      logWarn('codex', 'blueprints using an ingredient failed', { ingredientClassName, error });
      return [];
    }
    // By name, unnamed ones last.
    return refs.sort((a, b) =>
      a.nameLocalized === null || b.nameLocalized === null
        ? Number(a.nameLocalized === null) - Number(b.nameLocalized === null)
        : a.nameLocalized.localeCompare(b.nameLocalized, 'en'),
    );
  }
}

// ── pure mappers / helpers ────────────────────────────────────────────────────

function mapBuild(r: Record<string, unknown>): CodexBuild {
  const counts = (r['entity_counts'] ?? {}) as CodexBuild['entityCounts'];
  return {
    id: r['id'] as string,
    channel: r['channel'] as string,
    patchVersion: r['patch_version'] as string,
    buildNumber: r['build_number'] as string,
    schemaVersion: (r['schema_version'] as number) ?? 0,
    qualityScore: (r['quality_score'] as number | null) ?? null,
    toolVersion: (r['tool_version'] as string | null) ?? null,
    entityCounts: counts,
    isCurrent: (r['is_current'] as boolean) ?? false,
    extractedAt: (r['extracted_at'] as string | null) ?? null,
  };
}

/**
 * The ship size classes (S1-S6) of a ship list file, ascending — what
 * `shipSizeClasses` reads from the table (`payload->>sizeClass` of every row of the build).
 */
function shipSizeClassesOf(snap: ListSnapshot): number[] {
  const i = snap.key.get('sizeClass');
  if (i === undefined) return [];
  const sizes = new Set<number>();
  for (const row of snap.rows) {
    const text = jsonTextOf(row[i]);
    if (text === null) continue;
    const n = Number(text);
    if (Number.isInteger(n) && n >= 1 && n <= 6) sizes.add(n);
  }
  return [...sizes].sort((a, b) => a - b);
}

function mapListRow(kind: CodexKind, r: Record<string, unknown>): CodexListRow {
  return {
    classNameSlug: r['class_name'] as string,
    nameLocalized: (r['name_localized'] as string | null) ?? null,
    manufacturerCode: (r['manufacturer_code'] as string | null) ?? null,
    size: (r['size'] as number | null) ?? null,
    grade: (r['grade'] as string | null) ?? null,
    role: (r['role'] as string | null) ?? null,
    crewSize: (r['crew_size'] as number | null) ?? null,
    weaponClass: (r['weapon_class'] as string | null) ?? null,
    componentKind: (r['kind'] as string | null) ?? null,
    subType: (r['sub_type'] as string | null) ?? null,
    attachType: (r['attach_type'] as string | null) ?? null,
    speed: (r['speed'] as number | null) ?? null,
    isVariant: (r['is_variant'] as boolean) ?? false,
    payload: 'payload' in r ? r['payload'] : payloadFromAliases(r),
    // Blueprint-specific promoted columns (null for other kinds)
    blueprintCategory: kind === 'blueprint' ? ((r['category'] as string | null) ?? null) : null,
    blueprintTier: kind === 'blueprint' ? ((r['tier'] as number | null) ?? null) : null,
    craftTimeSec: kind === 'blueprint' ? ((r['craft_time_seconds'] as number | null) ?? null) : null,
  };
}

/** Rebuilds the payload slice of a {@link listSelect} read from its `p_<key>` columns. */
function payloadFromAliases(r: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) {
    if (k.startsWith(PAYLOAD_ALIAS) && v != null) out[k.slice(PAYLOAD_ALIAS.length)] = v;
  }
  return out;
}

function mapPort(p: Record<string, unknown>): CodexItemPort {
  return {
    parentClassName: p['parent_class_name'] as string,
    parentKind: p['parent_kind'] as string,
    portName: (p['port_name'] as string | null) ?? null,
    minSize: (p['min_size'] as number | null) ?? null,
    maxSize: (p['max_size'] as number | null) ?? null,
    types: (p['types'] as string[] | null) ?? [],
    flags: (p['flags'] as string[] | null) ?? [],
    portIndex: (p['port_index'] as number) ?? 0,
    // Hardpoint position on the hull (#137 part 3). NULL on every row ingested
    // before the uploader could read the hull mesh — a missing coordinate is
    // "unknown", never zero.
    helperName: (p['helper_name'] as string | null) ?? null,
    position: numericVector(p['position'], 3),
    rotation: numericVector(p['rotation'], 4),
  };
}

/**
 * A jsonb coordinate column as a finite numeric tuple, else null. The column is
 * jsonb, so anything could technically be in there; a half-valid vector must not
 * reach the projection math.
 */
function numericVector(value: unknown, length: number): number[] | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  return value.every((v) => typeof v === 'number' && Number.isFinite(v))
    ? (value as number[])
    : null;
}

function mapString(s: Record<string, unknown>): CodexEntityString {
  return {
    entityClassName: (s['entity_class_name'] as string) ?? '',
    entityKind: (s['entity_kind'] as string) ?? '',
    lang: (s['lang'] as Lang) ?? 'en',
    field: (s['field'] as string) ?? '',
    value: (s['value'] as string | null) ?? null,
    locKey: (s['loc_key'] as string | null) ?? null,
  };
}

/**
 * AND one `or(name ILIKE …, class_name ILIKE …)` group per search token onto a
 * PostgREST query — the shared Codex search dialect (see codex-search.ts), so
 * "p4 ar", "p4ar" and "black cutlass" find what a contiguous ILIKE missed.
 */
function applySearchTokens<Q extends { or(filters: string): Q }>(query: Q, term: string): Q {
  let out = query;
  for (const group of ilikeTokenGroups(term)) {
    out = out.or(group.flatMap((p) => [`name_localized.ilike.${p}`, `class_name.ilike.${p}`]).join(','));
  }
  return out;
}

/** PostgREST `or=ilike` is comma/paren-delimited — neutralise those chars. */
function escapeIlike(input: string): string {
  return input.replace(/[%,()]/g, ' ').trim();
}

/**
 * Column list of a head-only count query. Typed `string` on purpose: a literal
 * select makes supabase-js parse it into a row type, and checking that builder
 * against `BrowseFilterable` hits TS2589 ("excessively deep").
 */
// eslint-disable-next-line @typescript-eslint/no-inferrable-types -- the widening is the point, see above
const COUNT_ONLY_SELECT: string = 'class_name';

/** The three filter calls the default browse filters need — every PostgREST filter builder has them. */
interface BrowseFilterable {
  eq(column: string, value: boolean): this;
  or(filters: string): this;
  not(column: string, operator: string, value: string): this;
}

/**
 * The default filters every archive list shares — the index (`listByKind`),
 * its "also found in …" counts (`countSearchMatches`) and the FPS catalog
 * (`listFpsCatalog`). One place, so a count can never drift from the list it
 * points at (harden scan, 2026-09-25):
 *  - buyable records only (`is_variant = false`); the ammunition, manufacturer
 *    and blueprint tables have no such column;
 *  - no records without a name in ANY language — the game's own "! GERMAN_…
 *    TRANSLATION NOT FOUND … !" marker, English only an @-key — which are
 *    unfinished items. "!" sorts before every letter, so a dozen of them
 *    opened every armour list (audit 2026-09-25). NULL names stay;
 *  - for ships: no salvage wrecks, orbital sentries or probes, which the data
 *    files as vehicles but nobody flies.
 */
function applyDefaultBrowseFilters<T extends BrowseFilterable>(query: T, kind: CodexKind): T {
  let out = query;
  if (kind !== 'ammunition' && kind !== 'manufacturer' && kind !== 'blueprint') {
    out = out.eq('is_variant', false).or('name_localized.is.null,name_localized.not.like.!*');
  }
  if (kind === 'ship') {
    for (const prefix of NON_SHIP_VEHICLE_PREFIXES) out = out.not('class_name', 'ilike', `${prefix}*`);
  }
  if (kind === 'item') {
    // Engine plumbing is not an item a player can find, buy or carry (owner,
    // 2026-10-07: "Interna überall komplett entfernen"): seats, doors,
    // dashboards, HUD projectors, ship controllers, NPC archetypes, character
    // body parts. A record with no name in any language is the same thing —
    // the game never shows it. Liveries, flair models and everything else a
    // player owns keep their place.
    out = out
      .not('name_localized', 'is', 'null')
      .or(notInOrNull('attach_type', INTERNAL_ITEM_ATTACH_TYPES));
  }
  return out;
}

// INTERNAL_ITEM_ATTACH_TYPES (engine plumbing hidden from every list) lives in
// codex-list-engine.ts and is re-exported above.

/**
 * PostgREST `or` clause for "column is none of these values" that ALSO keeps
 * NULL rows. `not.in` alone drops them (SQL three-valued logic), which would
 * quietly hide records from the taxonomy's catch-all bucket. Values are the
 * taxonomy's own hardcoded tokens, but they get quoted anyway so a future entry
 * with a comma or space cannot break the filter grammar.
 */
function notInOrNull(column: string, values: readonly string[]): string {
  const list = values.map((v) => `"${v.replace(/"/g, '')}"`).join(',');
  return `${column}.is.null,${column}.not.in.(${list})`;
}

function mapIngredient(i: Record<string, unknown>): CodexBlueprintIngredient {
  return {
    blueprintClassName: (i['blueprint_class_name'] as string) ?? '',
    ingredientIndex: (i['ingredient_index'] as number) ?? 0,
    ingredientClassName: (i['ingredient_class_name'] as string | null) ?? null,
    quantity: (i['quantity'] as number) ?? 1,
    minQuality: (i['min_quality'] as number | null) ?? null,
    role: (i['role'] as string) ?? 'primary',
    nameLocalized: (i['name_localized'] as string | null) ?? null,
    entityKind: (i['entity_kind'] as string | null) ?? null,
  };
}

/**
 * Non-usable items (opt-in, package C) always come after every usable hit —
 * never above one or mixed in. Stable: the ranking inside each half stays.
 */
export function usableFirst(hits: PolySearchHit[]): PolySearchHit[] {
  const nonUsable = (h: PolySearchHit) => h.kind === 'item' && !isUsableAttachType(h.attachType);
  return [...hits.filter((h) => !nonUsable(h)), ...hits.filter(nonUsable)];
}

/**
 * The personal-armor `attach_type` values that make up the FPS armor section.
 * (`attach_type = 'Armor'` — no prefix — is SHIP hull armor, deliberately excluded.)
 */
export const FPS_ARMOR_ATTACH_TYPES = [
  'Char_Armor_Helmet',
  'Char_Armor_Torso',
  'Char_Armor_Arms',
  'Char_Armor_Legs',
  'Char_Armor_Undersuit',
  'Char_Armor_Backpack',
] as const;

/** Human slot token for a personal-armor attach_type ('Char_Armor_Helmet' → 'Helmet'). */
export function fpsArmorSlot(attachType: string | null | undefined): string | null {
  if (!attachType) return null;
  return attachType.startsWith('Char_Armor_') ? attachType.slice('Char_Armor_'.length) : attachType;
}

/** Pick the active-language string out of a LocalizedText, with fallbacks. */
export function pickLocalized(
  text: LocalizedText | null | undefined,
  lang: Lang,
  fallback = '',
): string {
  if (!text) return fallback;
  // Drop unresolved global.ini keys ('@...') so a missing translation falls
  // back to the other language or the caller's fallback, never a raw key.
  const clean = (v: string | undefined): string => {
    const s = (v ?? '').trim();
    // Drop unresolved '@'-keys AND Star-Citizen's untranslated-LOCID marker
    // ("! … TRANSLATION NOT FOUND FOR LOCID: … !"), which ships as a real value.
    return s && !s.startsWith('@') && !/translation not found/i.test(s) ? s : '';
  };
  const primary = lang === 'de' ? clean(text.de) : clean(text.en);
  return primary || clean(text.en) || clean(text.de) || fallback;
}

/**
 * Like pickLocalized, but the user-language value is used only when it is a
 * GENUINE translation: non-empty, not an unresolved '@'-key, and different
 * from the English copy (the extract ships identical EN text in the de field
 * for the untranslated remainder). Otherwise English (or the caller's
 * fallback) is returned — never a raw key, never a fake "translation". (#50)
 */
export function pickLocalizedDistinct(
  text: LocalizedText | null | undefined,
  lang: Lang,
  fallback = '',
): string {
  if (!text) return fallback;
  const clean = (v: string | undefined): string => {
    const s = (v ?? '').trim();
    // Drop unresolved '@'-keys AND Star-Citizen's untranslated-LOCID marker
    // ("! … TRANSLATION NOT FOUND FOR LOCID: … !"), which ships as a real value.
    return s && !s.startsWith('@') && !/translation not found/i.test(s) ? s : '';
  };
  const en = clean(text.en);
  if (lang !== 'en') {
    const primary = clean(text[lang]);
    if (primary && primary !== en) return primary;
  }
  return en || clean(text.de) || fallback;
}

/**
 * Full manufacturer name for a catalog row, in the app language.
 *
 * The name is REAL extracted game data, never a hand-written expansion table:
 * every entity payload carries `manufacturer.name`, the resolved
 * `@manufacturer_Name…` global.ini string the uploader copies off the record's
 * SCItemManufacturer (see `data-uploader/python/sc_extract/dataforge_extract.py`
 * → `extract_manufacturers` / `_manufacturer_ref`, and the `codex_manufacturers`
 * table that holds the same strings standalone). So "AEG" resolves to
 * "Aegis Dynamics" because the game says so, not because we mapped it.
 *
 * Rows whose payload carries no manufacturer record at all (a handful of
 * non-ship props in the ship table: comms probes, destructible objectives)
 * fall back to the promoted `manufacturer_code` column, and to null when even
 * that is empty — we never invent an expansion for an unknown code.
 */
export function manufacturerLabel(
  row: { payload?: unknown; manufacturerCode?: string | null } | null | undefined,
  lang: Lang,
): string | null {
  if (!row) return null;
  // The game's own "unknown" maker: its German name is the unfinished
  // placeholder "PH  Unknown Manufacturer", and even a clean "Unknown" badge
  // says nothing — 320 weapons and items carried one (audit 2026-09-25).
  if (row.manufacturerCode === UNKNOWN_MANUFACTURER_CODE) return null;
  const p = row.payload as { manufacturer?: { name?: LocalizedText } } | undefined;
  const name = pickLocalized(p?.manufacturer?.name, lang);
  if (name) return name;
  // A livery token in the code column ("Paint_Gladius_Black_…_Logo") is no
  // maker — printing it put a raw class name under a search hit.
  const code = row.manufacturerCode ?? null;
  return code && MANUFACTURER_CODE_SHAPE.test(code) ? code : null;
}

/** The catalog's "no known maker" code — never shown as a manufacturer. */
export const UNKNOWN_MANUFACTURER_CODE = 'UNKN';

/**
 * Shape of a real manufacturer code (RSI, AEGS, KLWE, 987). Paint items carry
 * their livery token in `manufacturer_code` instead ("Paint_400i_Black_…" — 940
 * one-off codes in the items table of build 4.9), each labelled with the maker's
 * name, so a facet built from them repeats "Roberts Space Industries" hundreds
 * of times. The same rule filters the server facet (codex_facet_values).
 */
const MANUFACTURER_CODE_SHAPE = /^[A-Z0-9]{2,6}$/;

/**
 * Manufacturer facet options for a list view: the option VALUE stays the
 * promoted `manufacturer_code` (that is what `listByKind` filters on), only the
 * LABEL is spelled out from the row payload's extracted name. A code whose rows
 * carry no resolvable name keeps the code as its own label. Sorted by what the
 * user actually reads, so the dropdown is alphabetical by manufacturer name.
 */
export function manufacturerFacetOptions(
  rows: readonly { payload?: unknown; manufacturerCode?: string | null }[],
  lang: Lang,
): { code: string; label: string }[] {
  const byCode = new Map<string, string>();
  for (const r of rows) {
    const code = r.manufacturerCode;
    if (!code || code === UNKNOWN_MANUFACTURER_CODE || !MANUFACTURER_CODE_SHAPE.test(code)) continue;
    const label = manufacturerLabel(r, lang) ?? code;
    const existing = byCode.get(code);
    // First resolved name wins; never let a later code-only row overwrite it.
    if (!existing || existing === code) byCode.set(code, label);
  }
  return [...byCode.entries()]
    .map(([code, label]) => ({ code, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Map an ngx-translate language code ('de', 'en', 'de-DE', …) to a codex data
 * Lang. SC content exists in both DE and EN (DE is ~97.6% genuinely translated,
 * not an English copy), so catalog content is rendered in the app language with
 * EN as the guaranteed fallback — see pickLocalized's fallback chain. (UC-08)
 */
export function toLang(lang: string | null | undefined): Lang {
  return (lang ?? '').toLowerCase().startsWith('de') ? 'de' : 'en';
}

// Re-export row aliases so consuming components can type narrowly if needed.
export type {
  CodexShipRow,
  CodexWeaponRow,
  CodexComponentRow,
  CodexItemRow,
  CodexAmmunitionRow,
  CodexManufacturerRow,
  LocalizedText,
};
