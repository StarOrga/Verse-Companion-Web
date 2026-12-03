// Possible outliers among the UEX community prices (r11-oq-uex-outliers). Pure, tested in price-outliers.spec.ts,
// used by the price table (/codex/commodities) and the trade route finder (/codex/trade-routes).
//
// The rule (ours, the owner asked for it): a price is a possible outlier when its commodity has at least
// OUTLIER_MIN_REPORTS reported prices of the same side (buy or sell) across terminals and the price is more than
// OUTLIER_FACTOR times their median or below the median divided by it. Nothing is hidden: the pages mark it.

import type { TerminalPrice } from './commodity-prices.util';

export type PriceSide = 'buy' | 'sell';

export const OUTLIER_MIN_REPORTS = 3;
export const OUTLIER_FACTOR = 3;

/** Median of a non-empty list (the mean of the two middle values for an even count); NaN for an empty one. */
export function median(values: readonly number[]): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Whether `value` is far off a sample of the same side's prices (the sample includes the value itself). */
export function isOutlierValue(value: number, sample: readonly number[]): boolean {
  if (sample.length < OUTLIER_MIN_REPORTS) return false;
  const m = median(sample);
  if (!(m > 0)) return false;
  return value > m * OUTLIER_FACTOR || value < m / OUTLIER_FACTOR;
}

/** The flagged prices of a price list, asked by side, commodity and terminal. */
export interface PriceOutliers {
  has(side: PriceSide, commodityId: number, terminalId: number): boolean;
  readonly size: number;
}

const keyOf = (side: PriceSide, commodityId: number, terminalId: number) => `${side}:${commodityId}:${terminalId}`;

/** Every possible outlier of the list. Pass the whole list (not a filtered view), so the median sees every report. */
export function priceOutliers(prices: readonly TerminalPrice[]): PriceOutliers {
  const groups = new Map<string, { terminalId: number; value: number }[]>();
  for (const p of prices) {
    for (const side of ['buy', 'sell'] as const) {
      const value = p[side];
      if (value === null || !(value > 0)) continue;
      const g = `${side}:${p.commodityId}`;
      let list = groups.get(g);
      if (!list) groups.set(g, (list = []));
      list.push({ terminalId: p.terminalId, value });
    }
  }
  const flagged = new Set<string>();
  for (const [g, list] of groups) {
    if (list.length < OUTLIER_MIN_REPORTS) continue;
    const sample = list.map((e) => e.value);
    const [side, id] = g.split(':');
    for (const e of list) if (isOutlierValue(e.value, sample)) flagged.add(keyOf(side as PriceSide, Number(id), e.terminalId));
  }
  return { has: (side, commodityId, terminalId) => flagged.has(keyOf(side, commodityId, terminalId)), size: flagged.size };
}
