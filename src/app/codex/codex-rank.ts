// "Einordnung" — percentile ranking of one ship inside a cohort (MASTER §3).
// -----------------------------------------------------------------------------
// PURE DOMAIN MODULE. The page computes every cohort ship's `KpiSheet` from its
// STOCK loadout with the existing `computeKpiSheet`, hands the array in here and
// gets back per-axis percentiles, the median polygon and a verdict band.
//
// Philosophy (concept wording): "Beschreiben, nicht vorschreiben" — a percentile
// is a POSITION in a field, not a score. A ship that lacks a value on an axis is
// excluded from that axis (it does not count as 0), and the axis renders a gap.
//
// Percentile definition (documented once, used everywhere):
//   pct(v) = ( |{c : c worse than v}| + 0.5 · |{c : c == v}| ) / n · 100
// where "worse" is `<` for higher-is-better axes and `>` for lower-is-better
// ones. The mid-rank half-credit is what keeps a field of identical ships at
// 50 % instead of 0 % or 100 %. The target itself IS part of its cohort.

import type { KpiKey } from './codex-mission';
import type { KpiShipInput, KpiSheet } from './codex-loadout-stats';
import { editionFamilyRoots } from './codex-edition-group';

/** The seven ship classes: a class gives the default axis list. */
export type RankClassId = 'combat' | 'transport' | 'exploration' | 'resources' | 'support' | 'multirole' | 'competition';
/** Class ids plus the lists only an Einsatz picks (travel, stealth) and the
 * classic card's 'defence'. ONE list per id: Kampf and Transport are shared
 * between class and Einsatz, there is no parallel system. */
export type RankProfileId = RankClassId | 'travel' | 'stealth' | 'defence';
export type RankScope = 'sizeClass' | 'all' | 'career' | 'role';

export interface RankAxis<K extends string = KpiKey> {
  key: K;
  labelKey: string;
  /** IR/EM/cross-section/mass: a smaller number ranks HIGHER. */
  lowerIsBetter: boolean;
}

export interface RankProfile<K extends string = KpiKey> {
  id: RankProfileId;
  labelKey: string;
  axes: readonly RankAxis<K>[];
}

// The designer authored the axis labels under short slugs, not under the raw
// KpiKey — `armorHp` is `codex.rank.axis.armor` (R4). Anything not listed here
// uses its KpiKey verbatim, which is what the other twelve axes are named.
const AXIS_LABEL_SLUG: Readonly<Partial<Record<KpiKey, string>>> = {
  armorHp: 'armor',
};

export function rankAxisLabelKey(key: KpiKey): string {
  return `codex.rank.axis.${AXIS_LABEL_SLUG[key] ?? key}`;
}

const axis = (key: KpiKey, lowerIsBetter = false): RankAxis => ({
  key,
  labelKey: rankAxisLabelKey(key),
  lowerIsBetter,
});

/** The classic card's three chips (MASTER §3). Unchanged, so the classic view
 * and `codex-missile.ts` keep their behaviour. */
export const RANK_PROFILES: readonly RankProfile[] = [
  {
    id: 'combat',
    labelKey: 'codex.rank.profile.combat',
    axes: [axis('alpha'), axis('sustainedDps'), axis('missiles'), axis('shieldHp'), axis('agility'), axis('boost')],
  },
  {
    id: 'defence',
    labelKey: 'codex.rank.profile.defense',
    axes: [
      axis('shieldHp'),
      axis('shieldRegen'),
      axis('hullHp'),
      axis('armorHp'),
      axis('agility'),
      axis('crossSection', true),
    ],
  },
  {
    id: 'transport',
    labelKey: 'codex.rank.profile.transport',
    axes: [
      axis('cargo'),
      axis('quantumRange'),
      axis('scm'),
      axis('mass', true),
      axis('hullHp'),
      axis('shieldHp'),
    ],
  },
] as const;

const profile = (id: RankProfileId, axes: RankAxis[]): RankProfile => ({
  id,
  labelKey: `codex.rank.profile.${id}`,
  axes,
});

/** Holotable axis lists (briefs/03.md): one list per class and per Einsatz,
 * only KPI that exist. Mining/salvage have no value in the data, see
 * `rankMissionNoteKey`. */
export const RANK_AXIS_PROFILES: readonly RankProfile[] = [
  RANK_PROFILES[0],
  RANK_PROFILES[2],
  profile('exploration', [
    axis('quantumRange'),
    axis('quantumSpeed'),
    axis('spool', true),
    axis('cargo'),
    axis('shieldHp'),
    axis('crossSection', true),
  ]),
  profile('resources', [
    axis('cargo'),
    axis('quantumRange'),
    axis('scm'),
    axis('hullHp'),
    axis('shieldHp'),
    axis('mass', true),
  ]),
  profile('support', [
    axis('hullHp'),
    axis('shieldHp'),
    axis('shieldRegen'),
    axis('quantumRange'),
    axis('scm'),
    axis('cargo'),
  ]),
  profile('multirole', [
    axis('sustainedDps'),
    axis('shieldHp'),
    axis('cargo'),
    axis('agility'),
    axis('quantumRange'),
    axis('hullHp'),
  ]),
  profile('competition', [
    axis('boost'),
    axis('maxSpeed'),
    axis('scm'),
    axis('agility'),
    axis('mass', true),
    axis('spool', true),
  ]),
  profile('travel', [
    axis('scm'),
    axis('maxSpeed'),
    axis('boost'),
    axis('quantumSpeed'),
    axis('quantumRange'),
    axis('spool', true),
  ]),
  profile('stealth', [
    axis('ir', true),
    axis('emIdle', true),
    axis('emMax', true),
    axis('crossSection', true),
    axis('agility'),
    axis('scm'),
  ]),
  RANK_PROFILES[1],
] as const;

export function rankProfileById(id: string | null | undefined): RankProfile {
  return RANK_AXIS_PROFILES.find((p) => p.id === id) ?? RANK_PROFILES[0];
}

// ── class and Einsatz → axis list ───────────────────────────────────────────

const CLASS_BY_CAREER_SUFFIX: Readonly<Record<string, RankClassId>> = {
  combat: 'combat',
  transporter: 'transport',
  transport: 'transport',
  exploration: 'exploration',
  resources: 'resources',
  support: 'support',
  multirole: 'multirole',
  competition: 'competition',
  // Strays. Judgement calls, flagged in the handoff: capital ships, gunships,
  // destroyers and snubfighters are fighting hulls; a starter and a ground
  // vehicle are generalists.
  capitalship: 'combat',
  gunship: 'combat',
  destroyer: 'combat',
  snubfighter: 'combat',
  starter: 'multirole',
  ground: 'multirole',
};

/** Class used when a career is missing or not in the table: the Kampf list,
 * what every ship showed before classes existed. */
export const RANK_DEFAULT_CLASS: RankClassId = 'combat';

function careerSuffix(career: string | null | undefined): string {
  return (career ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/^(vehicle_focus_|item_shipfocus_|vehicle_class_)/, '');
}

/** The class of a raw career key (`@vehicle_focus_Combat`, `@item_ShipFocus_Gunship`,
 * `@vehicle_class_destroyer` ...). Case and the leading `@` do not matter. */
export function rankClassOfCareer(career: string | null | undefined): RankClassId {
  return CLASS_BY_CAREER_SUFFIX[careerSuffix(career)] ?? RANK_DEFAULT_CLASS;
}

/** True when the career key is in the table (false = the fallback was used). */
export function rankCareerIsMapped(career: string | null | undefined): boolean {
  return Object.hasOwn(CLASS_BY_CAREER_SUFFIX, careerSuffix(career));
}

/** i18n key of the class's name, e.g. "Kampfschiff" (the strip's default label). */
export function rankClassLabelKey(c: RankClassId): string {
  return `codex.rank.class.${c}`;
}
/** i18n key of the plural, e.g. "Kampfschiffe" (the group selector). */
export function rankClassPluralKey(c: RankClassId): string {
  return `codex.rank.classPlural.${c}`;
}

/** Einsatz → axis list. `all` (the default) uses the class's list; a picked
 * Einsatz overrides it. `mining`/`salvage` use the Ressourcen list. */
export function rankProfileForMission(missionId: string, shipClass: RankClassId): RankProfileId {
  switch (missionId) {
    case 'combat':
      return 'combat';
    case 'transport':
      return 'transport';
    case 'travel':
      return 'travel';
    case 'stealth':
      return 'stealth';
    case 'mining':
    case 'salvage':
      return 'resources';
    default:
      return shipClass;
  }
}

/** The honest line for Einsaetze whose value does not exist in the data. */
export function rankMissionNoteKey(missionId: string): string | null {
  return missionId === 'mining' || missionId === 'salvage' ? 'codex.rank.noMiningData' : null;
}

/**
 * Who a ranking compares with, in the Holotable's words: "26 × Leichter Jäger",
 * "41 Kampfschiffe", "120 Schiffe". Shared by the Holotable strip and the
 * classic "Einordnung" card so both name the cohort the same way (#329).
 */
export function rankCohortLabel(
  t: { instant(key: string, params?: Record<string, unknown>): string },
  result: { cohortSize: number; scope: RankScope } | null,
  roleName: string | null,
  shipClass: RankClassId,
): string | null {
  if (!result) return null;
  const n = result.cohortSize;
  if (result.scope === 'role' && roleName) return t.instant('codex.holo.strip.cohortRole', { n, role: roleName });
  if (result.scope === 'career') return `${n} ${t.instant(rankClassPluralKey(shipClass))}`;
  return t.instant('codex.holo.strip.shipCount', { n });
}

// ── group names ─────────────────────────────────────────────────────────────

/** A group smaller than this does not give a fair median: the role group falls
 * back to the career group, that one to all ships. Measured group sizes:
 * Leichte Jaeger 26, Mittlere Frachter 21 (briefs/03.md). */
export const RANK_MIN_GROUP = 8;

/**
 * The group name from a ship's role label, to read after "Alle":
 * "Leichter Jäger" → "Leichten Jäger", "Light Fighter" → "Light Fighters".
 * A one-word label stays. German adjective endings are a rule of thumb.
 */
export function rankGroupName(roleLabel: string, lang: string): string {
  const label = roleLabel.trim();
  if (label === '') return label;
  const words = label.split(/\s+/);
  if (lang.startsWith('de')) {
    if (words.length > 1 && /er$/.test(words[0])) words[0] = words[0].replace(/er$/, 'en');
    return words.join(' ');
  }
  const last = words[words.length - 1];
  if (!/s$/i.test(last)) words[words.length - 1] = last + 's';
  return words.join(' ');
}

/**
 * Whether a role label names a kind of ship that reads after "Alle" ("Leichter Jäger", "Bomber")
 * or an activity that does not ("Expedition", "Bergbau", "Schwere Reparatur" — "Alle Expedition"
 * is wrong German). German only: an English label always takes the plural of {@link rankGroupName}.
 */
export function rankRoleReadsAsGroup(roleLabel: string, lang: string): boolean {
  if (!lang.startsWith('de')) return true;
  const words = roleLabel.trim().split(/\s+/);
  return /er$/.test(words[words.length - 1] ?? '');
}

/**
 * The band word from the place in the group, not from the mean percentile: "Rang 1 von 16"
 * always reads "oberes Viertel", never "im Mittelfeld" (B13). Rank 1 = 100, last = 0.
 */
export function rankBandOfPlace(rank: number | null, size: number): RankBand | null {
  if (rank == null || size < 2) return null;
  return rankBandOf(((size - rank) / (size - 1)) * 100);
}

/** One cohort member — the ranking never sees payloads, only sheets. */
export interface RankShipInput<K extends string = KpiKey> {
  className: string;
  /** The ship's localized display name, when the cohort read carried one —
   * lists that name cohort ships (the Holotable top-3) show it instead of a
   * humanized class name. Optional: cached cohorts from before it existed. */
  name?: string | null;
  /** ship size class (1..5) — the default scope groups by it. */
  sizeClass: number | null;
  career: string | null;
  /** The ship's role (`ships.role`, raw localisation key) — the third
   * comparison group. Optional: cohorts cached before it existed. */
  role?: string | null;
  sheet: [K] extends [KpiKey] ? Partial<KpiSheet> : Partial<Record<K, number | null>>;
}

export interface RankAxisResult<K extends string = KpiKey> {
  key: K;
  labelKey: string;
  lowerIsBetter: boolean;
  /** this ship's raw value; null = gap, the axis is not ranked. */
  value: number | null;
  /** 0..100, null when the axis is a gap or nobody in the cohort has data. */
  percentile: number | null;
  /** the cohort's median RAW value on this axis (for the tooltip). */
  medianValue: number | null;
  /** how many cohort ships carry a value on this axis. */
  cohortCount: number;
  /** true when the bar should paint red (MASTER §3: below 45 %). */
  weak: boolean;
  gapKey: string | null;
  /**
   * The radar's scale: this ship's value as a share of the best value in the
   * chosen comparison group — 0 at the centre, the group's best ship at the
   * rim (100), linear, so the rings read 33 / 67 / 100 %.
   */
  norm: number | null;
  /** The comparison group's median value on the same group scale. */
  compareNorm: number | null;
  /** `norm - compareNorm`, rounded; positive = this ship is better. */
  delta: number | null;
}

/** Matches the authored keys `codex.rank.band.low|mid|high` (R4). */
export type RankBand = 'low' | 'mid' | 'high';

export interface RankResult<K extends string = KpiKey> {
  profileId: RankProfileId;
  /** the scope the cohort was ACTUALLY built with — not necessarily the one
   * that was asked for (see `scopeFallbackKey`). */
  scope: RankScope;
  /** set when the requested scope had no discriminator on the target and the
   * cohort silently widened to `all`; the select must say so instead of
   * showing a `career` filter that never filtered anything. */
  scopeFallbackKey: string | null;
  /** ships in the cohort after the scope filter (including the target). */
  cohortSize: number;
  /** fixed profile order — drives the radar's spokes, vertices and captions. */
  axes: RankAxisResult<K>[];
  /** the same axes sorted by percentile desc (gaps last) — drives the bar list only. */
  bars: RankAxisResult<K>[];
  /** mean of the ranked axes' percentiles, null when no axis could be ranked. */
  overall: number | null;
  band: RankBand | null;
  bandKey: string | null;
  /** Place of the target in its group by `overall` (1 = best, ties share the
   * better place); null when `overall` is null. Out of `cohortSize`. */
  rank?: number | null;
  /** Which comparison groups the target can actually be put in — a scope
   * whose discriminator the ship lacks is offered disabled, never silently
   * widened behind the user's back. */
  scopeAvailable: Record<RankScope, boolean>;
  /** Ships per group (target included) for every scope the target can filter
   * by — the Holotable says "nur N Schiffe" for a group under RANK_MIN_GROUP. */
  scopeSizes?: Partial<Record<RankScope, number>>;
  /** Set when the group exists but differs on too few values for a verdict
   * (S2 missiles among S2 missiles): the card keeps its group bar and the
   * bars it has, and says this i18n key in place of the statistic. */
  thinKey?: string | null;
}

/** Percentile band thresholds (MASTER §3). */
export const RANK_BAND_LOW = 25;
export const RANK_BAND_HIGH = 75;

export function rankBandOf(overall: number | null): RankBand | null {
  if (overall == null) return null;
  if (overall < RANK_BAND_LOW) return 'low';
  if (overall > RANK_BAND_HIGH) return 'high';
  return 'mid';
}

/** Cohort restriction. `all` keeps everything; `sizeClass` / `career` keep the
 * ships sharing the target's value — a target with a null discriminator can
 * only ever be compared against the whole field, so we fall back to `all`
 * rather than returning a cohort of one. */
export interface RankGroupOptions {
  /** Group the career scope by class (strays join their class). Holo only. */
  careerByClass?: boolean;
  /** Count every hull once: editions of one hull (same records under another
   * file or edition badge, the catalog grid's rule) fold into one member (#968). */
  foldVariants?: boolean;
}

export function filterCohort<K extends string = KpiKey>(
  target: RankShipInput<K>,
  cohort: readonly RankShipInput<K>[],
  scope: RankScope,
  options: RankGroupOptions = {},
): RankShipInput<K>[] {
  const set = scopeFilter(target, cohort, scope, options);
  return options.foldVariants ? foldHullVariants(target, set) : set;
}

function scopeFilter<K extends string>(
  target: RankShipInput<K>,
  cohort: readonly RankShipInput<K>[],
  scope: RankScope,
  options: RankGroupOptions,
): RankShipInput<K>[] {
  const withTarget = cohort.some((c) => c.className === target.className)
    ? [...cohort]
    : [target, ...cohort];
  if (scope === 'all') return withTarget;
  if (scope === 'sizeClass') {
    if (target.sizeClass == null) return withTarget;
    return withTarget.filter((c) => c.sizeClass === target.sizeClass);
  }
  if (scope === 'role') {
    if (!target.role) return withTarget;
    return withTarget.filter((c) => c.role === target.role);
  }
  if (!target.career) return withTarget;
  if (options.careerByClass) {
    // The holo group "Alle Kampfschiffe": strays (Gunship, Destroyer ...) join their class.
    const cls = rankClassOfCareer(target.career);
    return withTarget.filter((c) => !!c.career && rankClassOfCareer(c.career) === cls);
  }
  return withTarget.filter((c) => c.career === target.career);
}

/**
 * One member per hull (#968): `DRAK_Caterpillar`, its Pirate and Best-in-Show
 * editions and a duplicate file record are one ship, so they count once in the
 * group size, the median and the place. The family is resolved inside the group
 * itself (an edition whose base sits in another group stays a member); the
 * family's base stands for it, and the target stands for its own family. A
 * member without a name never folds: the rule cannot prove anything about it.
 */
export function foldHullVariants<K extends string>(
  target: RankShipInput<K>,
  set: readonly RankShipInput<K>[],
): RankShipInput<K>[] {
  const roots = editionFamilyRoots(set.map((s) => ({ classNameSlug: s.className, nameLocalized: s.name ?? null })));
  if (roots.size === 0) return [...set];
  const familyOf = (className: string): string => roots.get(className) ?? className;
  const targetFamily = familyOf(target.className);
  return set.filter((s) => {
    const family = familyOf(s.className);
    if (family === targetFamily) return s.className === target.className;
    return family === s.className;
  });
}

/** Which scopes can filter anything for `target` (see `RankResult.scopeAvailable`). */
export function rankScopeAvailability<K extends string = KpiKey>(target: RankShipInput<K>): Record<RankScope, boolean> {
  return {
    all: true,
    career: !!target.career,
    role: !!target.role,
    sizeClass: target.sizeClass != null,
  };
}

/** Ships per available group (target included); unavailable scopes are left out. */
export function rankScopeSizes<K extends string = KpiKey>(
  target: RankShipInput<K>,
  cohort: readonly RankShipInput<K>[],
  options: RankGroupOptions = {},
): Partial<Record<RankScope, number>> {
  const available = rankScopeAvailability(target);
  const out: Partial<Record<RankScope, number>> = {};
  for (const scope of ['all', 'career', 'role', 'sizeClass'] as const) {
    if (available[scope]) out[scope] = filterCohort(target, cohort, scope, options).length;
  }
  return out;
}

/**
 * The Holotable's default group on opening a ship: the narrowest one the ship
 * belongs to (role → class → all). A group of the ship alone compares nothing,
 * so it needs at least one other ship; a small group is still the default —
 * the card says "nur N Schiffe" instead of widening it silently.
 */
export function narrowestRankScope<K extends string = KpiKey>(
  target: RankShipInput<K>,
  cohort: readonly RankShipInput<K>[],
  options: RankGroupOptions = {},
): RankScope {
  const sizes = rankScopeSizes(target, cohort, options);
  for (const scope of ['role', 'career'] as const) {
    const n = sizes[scope];
    if (n != null && n >= 2) return scope;
  }
  return 'all';
}

/** Where the radar's rim sits: the group's best value, or its 95th percentile. */
export type RankRim = 'best' | 'p95';

/** Linear-interpolated quantile of an ascending-sorted array, q in 0..1. */
function quantileSorted(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Place `value` on the 0..100 scale of the comparison `group`: 0 is a value
 * of 0 (the centre), 100 the rim, linear in between — so the radar's rings mean
 * 33 / 67 / 100 % of the rim. The rim is the group's best value (`rim='best'`,
 * the default every other caller keeps) or its 95th percentile (`'p95'`): one
 * outlier no longer pushes the rest of the group to the centre, values beyond
 * the rim clamp at 100. Lower-is-better axes mirror it: the rim is the smallest
 * value (or the 5th percentile) and the scale is rim / value, so "further out"
 * always reads "better". A p95 of 0 (a group that is mostly zero) falls back to
 * the best value rather than dividing by it.
 */
export function groupScale(
  value: number,
  group: readonly number[],
  lowerIsBetter: boolean,
  rim: RankRim = 'best',
): number | null {
  if (group.length === 0) return null;
  const sorted = [...group].sort((a, b) => a - b);
  const best = lowerIsBetter ? sorted[0] : sorted[sorted.length - 1];
  let edge = best;
  if (rim === 'p95') {
    const q = lowerIsBetter ? quantileSorted(sorted, 0.05) : quantileSorted(sorted, 0.95);
    if (!lowerIsBetter ? q > 0 : q >= 0) edge = q;
  }
  let t: number;
  if (lowerIsBetter) t = value <= 0 ? 1 : Math.max(0, edge) / value;
  else t = edge <= 0 ? 0 : value / edge;
  return Math.round(Math.max(0, Math.min(1, t)) * 1000) / 10;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The percentile of `value` inside `values` (see the header for the formula). */
export function percentileOf(
  value: number,
  values: readonly number[],
  lowerIsBetter: boolean,
): number | null {
  if (values.length === 0) return null;
  let worse = 0;
  let equal = 0;
  for (const v of values) {
    if (v === value) equal++;
    else if (lowerIsBetter ? v > value : v < value) worse++;
  }
  return Math.round(((worse + 0.5 * equal) / values.length) * 1000) / 10;
}

const WEAK_THRESHOLD = 45;

/** The single authored "this axis has no value" string (R4). */
export const RANK_AXIS_GAP_KEY = 'codex.rank.gapAxis';

/** The target's place among `set` by the same mean-of-percentiles score as
 * `overall`; the target's own cohort row (same className) is skipped, its
 * sheet may carry a custom loadout. */
function rankPlace<K extends string>(
  target: RankShipInput<K>,
  set: readonly RankShipInput<K>[],
  overall: number,
  axes: readonly { key: K; lowerIsBetter: boolean }[],
  valueOf: (ship: RankShipInput<K>, key: K) => number | null,
  numbersOf: (ships: readonly RankShipInput<K>[], key: K) => number[],
): number {
  const pools = axes.map((a) => ({ a, values: numbersOf(set, a.key) }));
  let better = 0;
  for (const ship of set) {
    if (ship.className === target.className) continue;
    const ps = pools
      .map(({ a, values }) => {
        const v = valueOf(ship, a.key);
        return typeof v === 'number' && Number.isFinite(v) ? percentileOf(v, values, a.lowerIsBetter) : null;
      })
      .filter((p): p is number => p != null);
    if (ps.length === 0) continue;
    const score = Math.round((ps.reduce((s, p) => s + p, 0) / ps.length) * 10) / 10;
    if (score > overall) better++;
  }
  return better + 1;
}

/**
 * Rank one ship against a cohort under one profile + scope. The maths knows
 * nothing about ships: a caller with its own axes (missiles, codex-missile.ts)
 * passes a profile object over its own key type.
 */
export function rankShip<K extends string = KpiKey>(
  target: RankShipInput<K>,
  cohort: readonly RankShipInput<K>[],
  options: {
    profile?: RankProfileId | RankProfile<K>;
    scope?: RankScope;
    /** Radar rim; the default `best` keeps every existing caller's numbers. */
    rim?: RankRim;
    /** Group the career scope by class (strays join their class). Holo only. */
    careerByClass?: boolean;
    /** Count every hull once (`foldHullVariants`). */
    foldVariants?: boolean;
    /** A group smaller than this widens role -> career -> all
     * (`RANK_MIN_GROUP`); unset = never. */
    minGroup?: number;
  } = {},
): RankResult<K> {
  const profile = (
    typeof options.profile === 'object' ? options.profile : rankProfileById(options.profile ?? 'combat')
  ) as RankProfile<K>;
  const requested = options.scope ?? 'sizeClass';
  // Rank hygiene: a scope whose discriminator the target does not carry cannot
  // filter anything. Report `all` + the reason rather than pretending the
  // cohort was narrowed.
  const scopeAvailable = rankScopeAvailability(target);
  const degraded = !scopeAvailable[requested];
  let scope: RankScope = degraded ? 'all' : requested;
  let scopeFallbackKey = degraded ? 'codex.rank.disabled.noData' : null;
  const groupOpts: RankGroupOptions = { careerByClass: options.careerByClass, foldVariants: options.foldVariants };
  let set = filterCohort(target, cohort, scope, groupOpts);
  if (options.minGroup != null && scope !== 'all' && scope !== 'sizeClass') {
    const chain: RankScope[] = scope === 'role' ? ['career', 'all'] : ['all'];
    for (const next of chain) {
      if (set.length >= options.minGroup) break;
      if (!scopeAvailable[next]) continue;
      scope = next;
      set = filterCohort(target, cohort, scope, groupOpts);
      scopeFallbackKey = 'codex.rank.disabled.smallGroup';
    }
  }
  const rim = options.rim ?? 'best';
  const valueOf = (ship: RankShipInput<K>, key: K): number | null =>
    (ship.sheet as Partial<Record<K, number | null>>)[key] ?? null;
  const numbersOf = (ships: readonly RankShipInput<K>[], key: K): number[] =>
    ships
      .map((c) => valueOf(c, key))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const axes: RankAxisResult<K>[] = profile.axes.map((a) => {
    const values = numbersOf(set, a.key);
    const value = valueOf(target, a.key);
    const usable = typeof value === 'number' && Number.isFinite(value);
    const percentile = usable ? percentileOf(value, values, a.lowerIsBetter) : null;
    const groupMedian = median(values);
    const norm = usable ? groupScale(value, values, a.lowerIsBetter, rim) : null;
    const compareNorm = groupMedian != null ? groupScale(groupMedian, values, a.lowerIsBetter, rim) : null;
    return {
      key: a.key,
      labelKey: a.labelKey,
      lowerIsBetter: a.lowerIsBetter,
      value: usable ? value : null,
      percentile,
      medianValue: groupMedian,
      cohortCount: values.length,
      weak: percentile != null && percentile < WEAK_THRESHOLD,
      // ONE authored gap string for every axis — there is no per-axis copy (R4).
      gapKey: usable ? null : RANK_AXIS_GAP_KEY,
      norm,
      compareNorm,
      delta: norm != null && compareNorm != null ? Math.round(norm - compareNorm) : null,
    };
  });

  const ranked = axes.map((a) => a.percentile).filter((p): p is number => p != null);
  const overall =
    ranked.length > 0 ? Math.round((ranked.reduce((s, p) => s + p, 0) / ranked.length) * 10) / 10 : null;
  const rank = overall == null ? null : rankPlace(target, set, overall, profile.axes, valueOf, numbersOf);
  // The verdict word follows the PLACE in the group, not the mean of the axis
  // percentiles: that mean clusters near 50, so "74.7 %" read as mid-field
  // while the ship placed near the top. Every consumer reads this one band.
  // A group too small for a place keeps the mean-based word, so the verdict
  // never loses its band.
  const band = rankBandOfPlace(rank, set.length) ?? rankBandOf(overall);

  // `axes` stays in the profile's fixed order — it drives the radar's spokes,
  // vertices and captions. Only the bar list is sorted by percentile desc,
  // gaps last (MASTER §3); it must NOT mutate `axes` in place.
  const bars = [...axes].sort((a, b) => (b.percentile ?? -1) - (a.percentile ?? -1));

  return {
    profileId: profile.id,
    scope,
    scopeFallbackKey,
    cohortSize: set.length,
    axes,
    bars,
    overall,
    band,
    bandKey: band ? `codex.rank.band.${band}` : null,
    rank,
    scopeAvailable,
    scopeSizes: rankScopeSizes(target, cohort, groupOpts),
  };
}

/**
 * The ship input the PAGE's own KPI sheet must be computed from for the
 * ranking. It has to carry the same fields the cohort sheets are built from
 * (hull, armor, cargo): the page's strip input only had flight + stats, so the
 * target's `cargo` was always null, "Transport" was reported as disabled for
 * EVERY hull and a Caterpillar on Einsatz Transport kept the Kampf axes (D3).
 */
export function rankTargetShipInput(payload: {
  flight?: unknown;
  hull?: unknown;
  armorHp?: number | null;
  cargoScu?: number | null;
  stats?: unknown;
  fuel?: { quantum?: number | null } | null;
} | null | undefined): Pick<KpiShipInput, 'flight' | 'hull' | 'armorHp' | 'cargoScu' | 'stats' | 'fuelQuantum'> | null {
  if (!payload) return null;
  return {
    fuelQuantum: payload.fuel?.quantum ?? null,
    flight: (payload.flight ?? null) as KpiShipInput['flight'],
    hull: (payload.hull ?? null) as KpiShipInput['hull'],
    armorHp: payload.armorHp ?? null,
    cargoScu: payload.cargoScu ?? null,
    stats: (payload.stats ?? null) as KpiShipInput['stats'],
  };
}

/** Why a profile chip is disabled — the concept's rule is "the hull physically
 * cannot do this role", phrased as a fact about the ship (B-C19). */
export function rankProfileDisabledReason(
  profile: RankProfileId,
  target: RankShipInput,
): string | null {
  if (profile === 'transport') {
    const cargo = target.sheet.cargo ?? null;
    if (cargo == null || cargo <= 0) return 'codex.rank.disabled.noCargo';
  }
  return null;
}

/**
 * The ship's career/role as the data carries it. The extractor emits the RAW
 * localisation key (`@vehicle_focus_Combat`) — we hand it through UNCHANGED and
 * let the component resolve it through the same entity-string path it already
 * uses for `role` in `codex-detail.component.ts`. Inventing a display string
 * here would mean a second, drifting translation of CIG's own vocabulary.
 */
export function resolveCareerLabel(career: string | null | undefined): string | null {
  const c = (career ?? '').trim();
  return c === '' ? null : c;
}

// ── remembered comparison group ──────────────────────────────────────────────
// An essential functional preference like `ComposerPrefsService`'s: no
// personal data, persisted unconditionally, failing open to "Alle Schiffe".
// localStorage is the instant, signed-out copy; a signed-in account also keeps
// it in `profiles.ui_prefs` under RANK_SCOPE_ACCOUNT_KEY (AccountPrefsService),
// which wins once loaded so the choice follows the user to another browser.

const RANK_SCOPE_PREF_KEY = 'sc.codex.rankScope';
export const RANK_SCOPE_ACCOUNT_KEY = 'codex.rankScope';
const PICKABLE_SCOPES: readonly RankScope[] = ['all', 'career', 'role'];

/** A stored value as a pickable group, or null for anything else. */
export function parseRankScopePref(v: unknown): RankScope | null {
  return typeof v === 'string' && (PICKABLE_SCOPES as readonly string[]).includes(v) ? (v as RankScope) : null;
}

/** `fallback`: the group before the user ever picked one ("all" for the classic
 * card, "role" in the Holotable). */
export function readRankScopePref(): RankScope;
export function readRankScopePref(fallback: null): RankScope | null;
export function readRankScopePref(fallback: RankScope): RankScope;
export function readRankScopePref(fallback: RankScope | null = 'all'): RankScope | null {
  try {
    return parseRankScopePref(localStorage.getItem(RANK_SCOPE_PREF_KEY)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeRankScopePref(scope: RankScope): void {
  try {
    localStorage.setItem(RANK_SCOPE_PREF_KEY, scope);
  } catch {
    /* private mode / quota — the choice still holds for this page */
  }
}

// ── cohort cache ─────────────────────────────────────────────────────────────
// localStorage (not IndexedDB): the payload is a few hundred small sheets, the
// API is synchronous — which keeps the ranking a pure computed() — and a quota
// failure is recoverable by simply recomputing. Keyed by build id + scope so a
// new extract never serves stale numbers. Every access is try/catch'd because
// Safari private mode throws on `localStorage` access itself.

// v2: the cohort drops salvage wrecks, sentries, probes and nameless records
// (archive audit 2026-09-25) — a v1 entry holds the old fleet.
// v3: every member carries its `role` (the third comparison group).
// v5: the sheets carry ir / emLoad from the power model (withPowerSignature).
// v4: a cohort with a failed payload chunk is never cached (holodeck polish 2026-10-08) —
// a v3 entry may hold such a half-fleet.
// v6: emIdle / emMax / emQuantum from the EM model (#967), the old emMax is emLoad.
// v7: the sheets run under the dock's default deal like the page's own (reserve shields, power
// bands), and the guns two levels below the hull (manned turrets) count.
const COHORT_CACHE_PREFIX = 'scc-codex-rank:v7';

export function cohortCacheKey(buildId: string, scope: RankScope, discriminator = ''): string {
  return `${COHORT_CACHE_PREFIX}:${buildId}:${scope}${discriminator ? `:${discriminator}` : ''}`;
}

export function readCohortCache(key: string): RankShipInput[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (e): e is RankShipInput =>
        !!e && typeof e === 'object' && typeof (e as RankShipInput).className === 'string',
    );
  } catch {
    return null;
  }
}

/** Roughly what one origin gets in localStorage; a cohort bigger than this
 * share of it can never be stored, and trying costs a serialise + a throw on
 * every single page view. */
const COHORT_CACHE_MAX_BYTES = 2_000_000;

export function writeCohortCache(key: string, ships: readonly RankShipInput[]): boolean {
  try {
    const blob = JSON.stringify(ships);
    // Two chars per byte is the pessimistic UTF-16 assumption browsers make.
    if (blob.length * 2 > COHORT_CACHE_MAX_BYTES) return false;
    localStorage.setItem(key, blob);
    return true;
  } catch {
    return false;
  }
}

/** Drop every cached cohort that does not belong to `buildId` (called after a
 * build switch so an old extract's sheets cannot linger). */
export function pruneCohortCache(buildId: string): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      // Older cache versions go too, whatever their build.
      if (k?.startsWith('scc-codex-rank:') && !k.startsWith(`${COHORT_CACHE_PREFIX}:${buildId}:`)) {
        doomed.push(k);
      }
    }
    for (const k of doomed) localStorage.removeItem(k);
  } catch {
    /* storage unavailable — nothing to prune */
  }
}
