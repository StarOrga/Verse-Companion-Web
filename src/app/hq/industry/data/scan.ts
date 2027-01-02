import { materialById } from '../../mining/data/work-order-reference';
import { DEBRIS, ORE_FACTS, OreKind, OreTier } from './industry-tables';

/**
 * "What is this signal?" The scanner shows one number for everything that stands together: the signal of one rock
 * times the number of rocks. Each ship ore has its own number, so the product names ore and count. Vehicle deposits
 * and hand deposits share one signal each, whatever gem is in them. Pure.
 */
export type SignalKind = OreKind | 'debris';

/** Signals of the current patch, by material (`MiningPlaces.signals`). */
export type LiveSignals = Readonly<Record<string, { readonly signal: number; readonly cluster: readonly [number, number] }>>;
/** Share of each material at the place the reader is at, by material. */
export type SharesHere = Readonly<Record<string, number>>;

export interface SignalRow {
  readonly id: string;
  readonly kind: SignalKind;
  /** Name of the ore, or a ship of that size for a wreck; null for a deposit that holds any of its gems. */
  readonly name: string | null;
  readonly tier: OreTier | null;
  readonly signal: number;
  readonly cluster: readonly [number, number];
  readonly materials: readonly string[];
}

export interface SignalHit extends SignalRow {
  readonly rocks: number;
  /** The game puts groups of this size together; more rocks means two groups next to each other. */
  readonly usual: boolean;
  /** Share of the rocks here that are this one; null without a known place, 0 = not found here. */
  readonly here: number | null;
  /** Only for a near hit: the signal this candidate would show. */
  readonly signalSum: number;
  readonly off: number;
}

export interface SignalAnswer {
  readonly value: number | null;
  readonly exact: readonly SignalHit[];
  /** "Did you mean": only while nothing fits exactly. */
  readonly near: readonly SignalHit[];
}

/** More than this nobody reads off one signal: clusters are 6 rocks (ships) and 25 (gems) at most. */
const MAX_ROCKS: Readonly<Record<SignalKind, number>> = { ship: 10, roc: 30, fps: 30, debris: 15 };
/** How far off a typed number may be to be offered as "did you mean". */
const NEAR_SHARE = 0.006;
const MAX_NEAR = 3;

/** One line per signal: every ship ore, the two deposit sizes, the debris sizes. */
export function signalTable(live: LiveSignals | null = null): SignalRow[] {
  const rows: SignalRow[] = ORE_FACTS.filter((o) => o.kind === 'ship').map((o) => ({
    id: o.id,
    kind: 'ship',
    name: materialById(o.id)?.name ?? o.id,
    tier: o.tier,
    signal: live?.[o.id]?.signal ?? o.signal,
    cluster: live?.[o.id]?.cluster ?? o.cluster,
    materials: [o.id],
  }));
  for (const kind of ['roc', 'fps'] as const) {
    const gems = ORE_FACTS.filter((o) => o.kind === kind);
    rows.push({
      id: kind,
      kind,
      name: null,
      tier: null,
      signal: live?.[gems[0].id]?.signal ?? gems[0].signal,
      cluster: [1, Math.max(...gems.map((g) => (live?.[g.id]?.cluster ?? g.cluster)[1]))],
      materials: gems.map((g) => g.id),
    });
  }
  for (const d of DEBRIS) rows.push({ id: d.id, kind: 'debris', name: d.example, tier: null, signal: d.signal, cluster: d.cluster, materials: [] });
  return rows;
}

/** "12.660", "12,660" and "12 660" are all 12660: the game groups by language. Null = no number. */
export function parseSignal(text: string | null | undefined): number | null {
  const digits = (text ?? '').replace(/[\s.,'\u202f\u00a0]/g, '');
  const n = /^\d{1,7}$/.test(digits) ? Number(digits) : 0;
  return n > 0 ? n : null;
}

const rank = (a: SignalHit, b: SignalHit): number =>
  Number(b.here !== 0) - Number(a.here !== 0) || Number(b.usual) - Number(a.usual) || a.rocks - b.rocks;

/** The candidates of a typed signal, best first. `here`: what stands at the place the reader is at. */
export function resolveSignal(value: number | null, live: LiveSignals | null = null, here: SharesHere | null = null): SignalAnswer {
  if (!value) return { value: null, exact: [], near: [] };
  const exact: SignalHit[] = [];
  const near: SignalHit[] = [];
  for (const row of signalTable(live)) {
    const rocks = Math.round(value / row.signal);
    if (rocks < 1 || rocks > MAX_ROCKS[row.kind] || (row.kind === 'debris' && rocks > row.cluster[1])) continue;
    const off = Math.abs(value - rocks * row.signal);
    if (off > value * NEAR_SHARE) continue;
    const shares = here ? row.materials.map((id) => here[id] ?? 0).filter((s) => s > 0) : [];
    const hit: SignalHit = {
      ...row,
      rocks,
      usual: rocks <= row.cluster[1],
      here: here && row.materials.length ? Math.max(0, ...shares) : null,
      signalSum: rocks * row.signal,
      off,
    };
    (off === 0 ? exact : near).push(hit);
  }
  exact.sort(rank);
  near.sort((a, b) => a.off - b.off || rank(a, b));
  return { value, exact, near: exact.length ? [] : near.slice(0, MAX_NEAR) };
}
