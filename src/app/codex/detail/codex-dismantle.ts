import type { MaterialPrice } from '../../hq/mining/data/work-order-prices.service';
import { salePriceId } from '../../hq/mining/data/work-order-reference';
import type { ScrapInfo, ScrapState } from '../../hq/data/scrap-info';
import { materialIdForIngredient } from '../materials/material-page.util';

/**
 * Dismantle ("Zerlegen") block of an item's crafting card (#1223): what the
 * item hands back in the fabricator and what that is worth.
 *
 * Source: the item's own blueprint row (`dismantle_yield`, `dismantlable`,
 * `dismantle_time_seconds`), derived by the uploader from the recipe
 * composition x the global dismantle efficiency (#1058, #1229). The value is
 * an estimate: each material at its best sale price (live through the price
 * proxy, else the reference list), quality ignored.
 */

/** One material handed back, as the card lists it. */
export interface DismantleLine {
  /** Class name of the material (codex resource). */
  readonly material: string;
  /** Display name. */
  readonly name: string;
  /** SCU handed back. */
  readonly amount: number;
  /** Reference-list material id, or null when the material is not on the list (no page, no price). */
  readonly materialId: string | null;
}

export interface DismantleView {
  /** 'yes' with or without lines, 'no' (blacklisted), 'unknown' (the data cannot settle it). */
  readonly state: ScrapState;
  /** Formatted dismantle time, or null when the blueprint states none. */
  readonly time: string | null;
  readonly lines: readonly DismantleLine[];
  /** The recorded yield is the empty list: the item is made only of materials that are never handed back. */
  readonly empty: boolean;
}

/** Builds the view from the blueprint row's scrap info; null when there is nothing at all to say. */
export function dismantleView(
  info: ScrapInfo,
  rawYield: unknown,
  time: string | null,
  nameOf: (className: string) => string,
): DismantleView | null {
  const lines = (info.yield ?? []).map((l) => ({
    material: l.material,
    name: nameOf(l.material),
    amount: l.amount,
    materialId: materialIdForIngredient(l.material),
  }));
  if (info.state === 'unknown' && time == null) return null;
  return { state: info.state, time, lines, empty: info.state === 'yes' && Array.isArray(rawYield) && rawYield.length === 0 };
}

/** The value of one line, or null when the material has no price. */
export interface DismantleLineValue {
  readonly line: DismantleLine;
  readonly value: number | null;
  readonly source: MaterialPrice['source'] | null;
}

export interface DismantleValue {
  readonly lines: readonly DismantleLineValue[];
  /** Sum of the priced lines (aUEC); null when no line has a price. */
  readonly total: number | null;
  /** Some lines carry no price, so the total is a lower bound. */
  readonly partial: boolean;
  /** At least one price is a list fallback, not a live price. */
  readonly usesReference: boolean;
}

/**
 * Prices each yield line at its material's sale price. A material missing from
 * the reference list, or one whose price is 0 (unknown), has no value and makes
 * the total partial instead of counting as zero.
 */
export function dismantleValue(
  lines: readonly DismantleLine[],
  priceOf: (materialId: string) => MaterialPrice,
): DismantleValue {
  let total = 0;
  let priced = 0;
  let usesReference = false;
  const out = lines.map((line): DismantleLineValue => {
    if (!line.materialId) return { line, value: null, source: null };
    const p = priceOf(salePriceId(line.materialId));
    if (!(p.price > 0)) return { line, value: null, source: null };
    const value = line.amount * p.price;
    total += value;
    priced++;
    if (p.source === 'reference') usesReference = true;
    return { line, value, source: p.source };
  });
  return {
    lines: out,
    total: priced > 0 ? total : null,
    partial: priced < lines.length,
    usesReference,
  };
}
