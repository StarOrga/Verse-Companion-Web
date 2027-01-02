import { TerminalPrice, normName } from '../../../codex/commodities/data/commodity-prices.util';
import { priceOutliers } from '../../../codex/commodities/data/price-outliers';
import { OrbitMap, TerminalInfo } from '../../../codex/commodities/data/terminal-places';
import { Way, wayBetween, wayGm } from '../../../codex/trade-routes/travel.util';
import { materialById } from '../../mining/data/work-order-reference';

/**
 * "Who buys it, and is that on my way?" Ranks the buyers of one material. Prices are UEX reports, the way comes from
 * UEX's distances between orbits. A buyer whose place has no known distance is judged by its star system only. Pure.
 */

/** A detour is on the way up to a quarter of the direct way, or this far inside one planet's neighbourhood. */
const DETOUR_SHARE = 0.25;
const NEAR_GM = 5;

/** A stretch of the way: whole Gm (null = not known, or inside one orbit) and the jumps in it. */
interface Stretch {
  readonly gm: number | null;
  readonly jumps: number;
}

export interface Buyer {
  readonly price: TerminalPrice;
  /** aUEC per SCU. */
  readonly pays: number;
  /** Far off what the others pay: a typing error more often than a bargain, so it is never recommended. */
  readonly outlier: boolean;
  /** From the start to the buyer; null without a start or without a known way. */
  readonly way: Way | null;
  readonly gm: number | null;
  readonly onWay: boolean;
}

export interface BuyerAnswer {
  /** Dearest first. */
  readonly list: readonly Buyer[];
  /** Best buyer on the way, and the best price anywhere. */
  readonly onWay: Buyer | null;
  readonly top: Buyer | null;
  /** What the amount loses by staying on the way, in aUEC; null without an amount. */
  readonly costOfWay: number | null;
}

/** The prices of one material: matched by its in-game name, as everywhere. */
export function sellPricesOf(prices: readonly TerminalPrice[], materialId: string): TerminalPrice[] {
  const name = normName(materialById(materialId)?.name ?? '');
  return name ? prices.filter((p) => p.sell !== null && normName(p.commodity) === name) : [];
}

const stretch = (way: Way | null): Stretch | null => (way ? { gm: way.legs.length ? wayGm(way) : 0, jumps: way.jumps } : null);

/** Whether a buyer lies on the way from `start` to `target`; without a target: whether no jump is needed. */
export function isOnWay(here: Stretch | null, there: Stretch | null, direct: Stretch | null, hasTarget: boolean): boolean {
  if (!here) return false;
  if (!hasTarget) return here.jumps === 0;
  if (!there || !direct) return false;
  if (here.jumps + there.jumps > direct.jumps) return false;
  const extra = (here.gm ?? 0) + (there.gm ?? 0) - (direct.gm ?? 0);
  return extra <= Math.max(NEAR_GM, (direct.gm ?? 0) * DETOUR_SHARE);
}

export interface BuyerQuery {
  readonly start: TerminalInfo | null;
  readonly target: TerminalInfo | null;
  readonly scu: number;
}

export function findBuyers(
  prices: readonly TerminalPrice[],
  materialId: string,
  q: BuyerQuery,
  terminals: ReadonlyMap<number, TerminalInfo>,
  map: OrbitMap | null,
): BuyerAnswer {
  const odd = priceOutliers(prices);
  const between = (a: TerminalInfo | null | undefined, b: TerminalInfo | null | undefined) => (map ? wayBetween(a, b, map) : null);
  const direct = stretch(between(q.start, q.target));
  const list = sellPricesOf(prices, materialId)
    .map((price): Buyer => {
      const at = terminals.get(price.terminalId);
      const way = between(q.start, at);
      return {
        price,
        pays: price.sell ?? 0,
        outlier: odd.has('sell', price.commodityId, price.terminalId),
        way,
        gm: way ? wayGm(way) : null,
        onWay: isOnWay(stretch(way), q.target ? stretch(between(at, q.target)) : null, direct, q.target !== null),
      };
    })
    .sort((a, b) => b.pays - a.pays || (a.way?.jumps ?? 99) - (b.way?.jumps ?? 99) || (a.gm ?? Infinity) - (b.gm ?? Infinity) || a.price.terminal.localeCompare(b.price.terminal));
  const sound = list.filter((b) => !b.outlier);
  const top = sound[0] ?? null;
  const onWay = sound.find((b) => b.onWay) ?? null;
  return { list, top, onWay, costOfWay: top && onWay && q.scu > 0 ? (top.pays - onWay.pays) * q.scu : null };
}
