// Value range filters of the FPS list (concept round 9, r9-d-filters: "Schaden mindestens",
// "Masse höchstens" next to the existing select filters, in the link like them).
// -----------------------------------------------------------------------------
// PURE: no Angular, no I/O. The list hands in one value record per class name (read from data
// the Codex already serves: the weapon rank cohort, the armour rating RPC) and the bounds the
// reader typed; nothing here invents a value. A row without the value never passes a set bound
// of that value: "unknown" is not "zero".
import type { ArmorRatingRow } from './codex.service';
import type { ItemRankMetrics } from './codex-item-rank';

export type FpsRangeCategory = 'weapon' | 'armor';

/** One filterable value. The key is also the URL stem: `<key>Min` / `<key>Max`. */
export type FpsRangeKey = 'dmg' | 'dps' | 'rof' | 'mass' | 'dr' | 'tmin' | 'tmax' | 'carry';

export interface FpsRangeDef {
  key: FpsRangeKey;
  /** i18n key of the label (`fps.ranges.<key>`). */
  labelKey: string;
  /** Unit as shown next to the inputs; '' for a plain count. Not translated: SI and game units. */
  unit: string;
  /** Step of the number inputs. */
  step: number;
  /** Temperatures go below zero; every other value is a non-negative amount. */
  allowNegative?: boolean;
}

const def = (key: FpsRangeKey, unit: string, step: number, allowNegative = false): FpsRangeDef => ({
  key,
  labelKey: `fps.ranges.${key}`,
  unit,
  step,
  allowNegative,
});

/** The ranges per category, in the order the filter bar shows them. */
export const FPS_RANGE_DEFS: Readonly<Record<FpsRangeCategory, readonly FpsRangeDef[]>> = {
  weapon: [def('dmg', '', 1), def('dps', '', 1), def('rof', 'RPM', 10)],
  armor: [def('mass', 'kg', 1), def('dr', '%', 1), def('tmin', '°C', 1, true), def('tmax', '°C', 1, true), def('carry', 'K µSCU', 1)],
};

/** Every def of both categories: the URL writer clears the other category's keys too. */
export const ALL_FPS_RANGE_DEFS: readonly FpsRangeDef[] = [...FPS_RANGE_DEFS.weapon, ...FPS_RANGE_DEFS.armor];

/** The numbers of one record, in the units the inputs use. A missing key = the data has no value. */
export type FpsValues = Partial<Record<FpsRangeKey, number>>;

export interface RangeBound {
  min: number | null;
  max: number | null;
}

export type FpsRanges = Partial<Record<FpsRangeKey, RangeBound>>;

/** The URL keys of one value. */
export function rangeParamKeys(key: FpsRangeKey): { min: string; max: string } {
  return { min: `${key}Min`, max: `${key}Max` };
}

/**
 * One typed or linked bound: a finite number, or null. Text, an empty field and (unless the value
 * may be negative) a negative number are no bound at all, never an error.
 */
export function parseBound(raw: string | number | null | undefined, allowNegative = false): number | null {
  if (raw === null || raw === undefined) return null;
  const text = typeof raw === 'number' ? String(raw) : raw.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  if (n < 0 && !allowNegative) return null;
  return n;
}

/** A bound pair as it may be applied: min > max names no row, so both are dropped. */
export function normalizeBound(b: RangeBound): RangeBound | null {
  if (b.min === null && b.max === null) return null;
  if (b.min !== null && b.max !== null && b.min > b.max) return null;
  return b;
}

/** The ranges a link carries for these defs; anything invalid is left out without a word. */
export function rangesFromQuery(get: (key: string) => string | null, defs: readonly FpsRangeDef[]): FpsRanges {
  const out: FpsRanges = {};
  for (const d of defs) {
    const k = rangeParamKeys(d.key);
    const b = normalizeBound({ min: parseBound(get(k.min), d.allowNegative), max: parseBound(get(k.max), d.allowNegative) });
    if (b) out[d.key] = b;
  }
  return out;
}

/**
 * The fields' text a link restores, `<key>.<min|max>`: every bound that parses, an inverted pair (min > max)
 * included. The fields then show it in the warning frame and the list ignores it, exactly as when the reader types
 * an inverted pair; text and (where not allowed) negative amounts are still left out.
 */
export function rangeTextsFromQuery(get: (key: string) => string | null, defs: readonly FpsRangeDef[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of defs) {
    const k = rangeParamKeys(d.key);
    const min = parseBound(get(k.min), d.allowNegative);
    const max = parseBound(get(k.max), d.allowNegative);
    if (min !== null) out[`${d.key}.min`] = String(min);
    if (max !== null) out[`${d.key}.max`] = String(max);
  }
  return out;
}

/** The query entries for every def: a set bound as its number, every other key null (removed). */
export function rangesToQuery(ranges: FpsRanges, defs: readonly FpsRangeDef[] = ALL_FPS_RANGE_DEFS): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const d of defs) {
    const k = rangeParamKeys(d.key);
    const b = ranges[d.key];
    out[k.min] = b && b.min !== null ? String(b.min) : null;
    out[k.max] = b && b.max !== null ? String(b.max) : null;
  }
  return out;
}

/** Parsed ranges back into the fields' text, `<key>.<min|max>` (a link restores what the reader had typed). */
export function rangeTextsOf(ranges: FpsRanges): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, b] of Object.entries(ranges)) {
    if (b?.min != null) out[`${key}.min`] = String(b.min);
    if (b?.max != null) out[`${key}.max`] = String(b.max);
  }
  return out;
}

/** How many values carry a bound: each counts once in the filter toggle's "(n)". */
export function activeRangeCount(ranges: FpsRanges): number {
  return Object.values(ranges).filter((b) => b && normalizeBound(b)).length;
}

/**
 * Whether one record passes every set range. Bounds are inclusive; a record without the value
 * (no record at all, or the key missing) fails a set bound of it.
 */
export function passesRanges(values: FpsValues | undefined, ranges: FpsRanges): boolean {
  for (const key of Object.keys(ranges) as FpsRangeKey[]) {
    const b = ranges[key];
    if (!b || !normalizeBound(b)) continue;
    const v = values?.[key];
    if (v === undefined || !Number.isFinite(v)) return false;
    if (b.min !== null && v < b.min) return false;
    if (b.max !== null && v > b.max) return false;
  }
  return true;
}

/** The defs at least one record of the loaded category has a value for: a range without data does not show. */
export function rangeDefsWithData(defs: readonly FpsRangeDef[], values: ReadonlyMap<string, FpsValues>): FpsRangeDef[] {
  return defs.filter((d) => {
    for (const v of values.values()) if (v[d.key] !== undefined) return true;
    return false;
  });
}

/** Drop ranges of values the category does not offer (a stale or typed link). */
export function keepOfferedRanges(ranges: FpsRanges, offered: readonly FpsRangeDef[]): FpsRanges {
  const keys = new Set(offered.map((d) => d.key));
  const out: FpsRanges = {};
  for (const k of Object.keys(ranges) as FpsRangeKey[]) if (keys.has(k) && ranges[k]) out[k] = ranges[k];
  return out;
}

/** A weapon's values from its rank-cohort metrics (alpha = damage per shot, fire rate in RPM). */
export function fpsWeaponValues(m: ItemRankMetrics): FpsValues {
  const out: FpsValues = {};
  if (m.alpha !== undefined) out.dmg = m.alpha;
  if (m.dps !== undefined) out.dps = m.dps;
  if (m.fireRate !== undefined) out.rof = m.fireRate;
  return out;
}

/** An armour piece's values from the armour rating row (damage reduction already in %; carry in µSCU → K µSCU). */
export function fpsArmorValues(v: ArmorRatingRow['values']): FpsValues {
  const out: FpsValues = {};
  const put = (k: FpsRangeKey, n: number | null) => {
    if (n !== null && Number.isFinite(n)) out[k] = n;
  };
  put('mass', v.mass);
  put('dr', v.damageReduction);
  put('tmin', v.tempMin);
  put('tmax', v.tempMax);
  put('carry', v.carryMicroScu !== null ? v.carryMicroScu / 1000 : null);
  return out;
}
