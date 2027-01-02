import { refinedAmount } from '../../mining/data/work-order-payout';
import { YIELD_FACTOR, isRefinable, materialById, methodById, refineryById, salePriceId } from '../../mining/data/work-order-reference';
import { materialIdByName } from './industry-tables';

/**
 * "Is it worth it?" Per material of a haul: what the sale brings after refining, and whether the player needs it
 * himself: it is missing on the build list, lies in the storage already, or one of his blueprints is made of it. Pure.
 *
 * Quality does not change the sale price: terminals pay per SCU of a material, and the price reports carry no quality.
 * It changes what is crafted from it: in every recipe the effect is neutral at 500, a bonus above, a malus below
 * (game data 5.0). Some recipes also demand a minimum.
 */
export const NEUTRAL_QUALITY = 500;

export interface HaulLine {
  readonly materialId: string;
  /** Raw SCU. */
  readonly scu: number;
  readonly quality: number | null;
}

/** Open amounts of the build list and what the storage holds, by material id. */
export interface Needs {
  readonly wanted: Readonly<Record<string, number>>;
  readonly stored: Readonly<Record<string, number>>;
}

/** One blueprint that takes a material. */
export interface MaterialUse {
  readonly id: string;
  readonly minQuality: number;
}

export interface BlueprintUse {
  readonly total: number;
  /** Blueprints of the player made of it; null = the journal was not read. */
  readonly mine: number | null;
  /** Blueprints of the player whose minimum this quality misses. */
  readonly tooLow: number;
}

/** `keep` covers a gap of the build list, `split` covers it and leaves something to sell. */
export type Advice = 'keep' | 'split' | 'sell' | 'unknown';

export interface WorthRow {
  readonly materialId: string;
  /** What comes out: the material itself, or the product of raw structural salvage. */
  readonly productId: string;
  readonly rawScu: number;
  readonly scu: number;
  readonly refined: boolean;
  readonly quality: number | null;
  /** aUEC per SCU; null = nobody is known to buy it. */
  readonly price: number | null;
  readonly value: number | null;
  /** Null = signed out or not read: unknown, not zero. */
  readonly wanted: number | null;
  readonly stored: number | null;
  readonly missing: number | null;
  readonly blueprints: BlueprintUse | null;
  /** -1 worse, 0 standard, 1 better than standard when crafted from it; null without a quality. */
  readonly crafting: -1 | 0 | 1 | null;
  readonly advice: Advice;
}

export interface WorthAnswer {
  readonly rows: readonly WorthRow[];
  readonly gross: number;
  readonly fee: number;
  readonly net: number;
  /** Rows nobody is known to buy: they are not in the sum. */
  readonly unpriced: number;
  readonly scu: number;
}

export interface WorthContext {
  readonly refineryId: string | null;
  /** Null = sold raw (gems, hull material) or the best method for an ore. */
  readonly methodId: string | null;
  readonly fee: number | null;
  readonly priceOf: (materialId: string) => number | null;
  readonly needs: Needs | null;
  readonly usesOf: (materialId: string) => readonly MaterialUse[] | null;
  /** Lower-case class names of the player's blueprints; null = the journal was not read. */
  readonly ownedBlueprints: ReadonlySet<string> | null;
}

/** What the player still wants and has, from the names of his own lists. */
export function needsOf(
  supplies: readonly { readonly name: string; readonly amount: number; readonly done: boolean }[],
  stock: readonly { readonly name: string; readonly qty: number; readonly unit: string }[],
): Needs {
  const wanted: Record<string, number> = {};
  const stored: Record<string, number> = {};
  const put = (into: Record<string, number>, name: string, n: number) => {
    const id = n > 0 ? materialIdByName(name) : null;
    if (id) into[id] = (into[id] ?? 0) + n;
  };
  for (const s of supplies) if (!s.done) put(wanted, s.name, s.amount);
  for (const s of stock) if (s.unit === 'scu') put(stored, s.name, s.qty);
  return { wanted, stored };
}

/** What one line of a haul is at the end: the product and its SCU. Gems and hull material stay what they are. */
export function productOf(line: HaulLine, refineryId: string | null, methodId: string | null): { productId: string; scu: number; refined: boolean } | null {
  const material = materialById(line.materialId);
  if (!material || !(line.scu > 0)) return null;
  if (!isRefinable(material)) return { productId: material.id, scu: line.scu, refined: false };
  const method = methodById(methodId);
  const bonus = refineryById(refineryId)?.bonus[material.id] ?? 0;
  return { productId: salePriceId(material.id), scu: refinedAmount(line.scu, bonus, method ? YIELD_FACTOR[method.yieldTier] : 1), refined: true };
}

function blueprintsFor(uses: readonly MaterialUse[] | null, quality: number | null, owned: ReadonlySet<string> | null): BlueprintUse | null {
  if (!uses) return null;
  const mine = owned ? uses.filter((u) => owned.has(u.id.toLowerCase())) : [];
  return {
    total: uses.length,
    mine: owned ? mine.length : null,
    tooLow: mine.filter((u) => quality !== null && u.minQuality > 1 && quality < u.minQuality).length,
  };
}

/** The answer for a haul. Lines of one material share one gap; the best quality fills it first: crafted from it makes a difference, sold it does not. */
export function worthOf(lines: readonly HaulLine[], ctx: WorthContext): WorthAnswer {
  const items = lines.flatMap((line) => {
    const out = productOf(line, ctx.refineryId, ctx.methodId);
    return out ? [{ line, out }] : [];
  });
  const missing = new Map<number, number>();
  const { needs } = ctx;
  if (needs) {
    const left = new Map<string, number>();
    const order = items.map((_, i) => i).sort((a, b) => (items[b].line.quality ?? 0) - (items[a].line.quality ?? 0) || a - b);
    for (const i of order) {
      const { productId, scu } = items[i].out;
      const gap = left.get(productId) ?? Math.max(0, (needs.wanted[productId] ?? 0) - (needs.stored[productId] ?? 0));
      missing.set(i, gap);
      left.set(productId, Math.max(0, gap - scu));
    }
  }
  const rows = items.map(({ line, out }, i): WorthRow => {
    const price = ctx.priceOf(out.productId) || null;
    const gap = missing.get(i) ?? 0;
    return {
      materialId: line.materialId,
      productId: out.productId,
      rawScu: line.scu,
      scu: out.scu,
      refined: out.refined,
      quality: line.quality,
      price,
      value: price === null ? null : out.scu * price,
      wanted: needs ? (needs.wanted[out.productId] ?? 0) : null,
      stored: needs ? (needs.stored[out.productId] ?? 0) : null,
      missing: needs ? gap : null,
      blueprints: blueprintsFor(ctx.usesOf(out.productId), line.quality, ctx.ownedBlueprints),
      crafting: line.quality === null ? null : (Math.sign(line.quality - NEUTRAL_QUALITY) as -1 | 0 | 1),
      advice: gap > 0 ? (out.scu > gap && price !== null ? 'split' : 'keep') : price !== null ? 'sell' : 'unknown',
    };
  });
  const gross = rows.reduce((s, r) => s + (r.value ?? 0), 0);
  const fee = Math.max(0, ctx.fee ?? 0);
  return { rows, gross, fee, net: gross - fee, unpriced: rows.filter((r) => r.price === null).length, scu: rows.reduce((s, r) => s + r.scu, 0) };
}

/** Where the whole haul ends up as the most value, best station first; `scu` decides while a price is missing. */
export function rankRefineries(lines: readonly HaulLine[], refineryIds: readonly string[], methodId: string | null, priceOf: (materialId: string) => number | null): { refineryId: string; scu: number; value: number | null }[] {
  const haul = lines.filter((l) => {
    const m = materialById(l.materialId);
    return l.scu > 0 && !!m && isRefinable(m);
  });
  if (!haul.length) return [];
  return refineryIds
    .map((refineryId) => {
      let scu = 0;
      let value: number | null = 0;
      for (const line of haul) {
        const out = productOf(line, refineryId, methodId);
        if (!out) continue;
        const price = priceOf(out.productId);
        scu += out.scu;
        value = value === null || price === null ? null : value + out.scu * price;
      }
      return { refineryId, scu, value };
    })
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.scu - a.scu || a.refineryId.localeCompare(b.refineryId));
}
