// Ship signature MODEL (#967) — our own estimate, never a game value.
//
// The game files carry no ship-level idle or maximum EM/IR. They carry one
// signature per component state: `<state>.em.nominal` / `<state>.ir.nominal`.
// Checked against the raw LIVE 4.10.2 extract and the StarCitizenWiki item
// pages, that nominal is the emission at FULL allocation:
//   * Ecouter radar: consumeSegments 5, minFraction 0.4, em.nominal 1800 —
//     the wiki lists 720–1,800 over 2–5 segments (360 per segment).
//   * Maelstrom power plant: generateSegments 20, em.nominal 9900 — wiki
//     0–9,900 at 495 per segment.
// So a component emits `nominal × assigned / segments`, and an item with
// minFraction 1 (quantum drives) or no segment draw emits its nominal flat.
// `powerRanges.<band>.modifier` (0.7 / 0.85 / 1 on consumers, 1 on reactors)
// is NOT applied: the wiki's per-segment figures are linear, so the modifier
// reads as a performance curve, not an emission one.
//
// Formula
//   item EM  = em.nominal × s / S        (S = full segments, s = assigned)
//   reactor  = Σ reactor em.nominal × min(load, capacity) / capacity
//              (load = Σ assigned consumer segments — EM follows consumed power)
//   IR       = Σ ir.nominal × s / S      (only coolers carry IR in the data)
//              — or, when the coolers state their coolant output, the
//              COOLING model below (#1316)
//   ship     = (Σ item EM + reactor EM) × hull armor EM factor (IR alike)
// Scenarios
// Thrusters are left out (their EM follows throttle, not power allocation).
// The reactor load is capped at its capacity: an allocation cannot draw more.
//   idle    — every consumer and cooler at its minimum (⌈S × minFraction⌉),
//             shields and quantum drive off
//   max     — every consumer, cooler and shield at S, quantum drive off
//   quantum — like max, but the shield off and the quantum drive on (the
//             wiki's exclusive "Quantum" scenario)
//   current — the strip's allocation: each item gets its column's share
//             (allocated / demanded segments) of its full segments, cut or
//             channel-less columns off (`emModelAssigned`)
// `decayRate` (0.15 everywhere) is a transient after a change, not part of
// the steady-state value, and is ignored.
//
// Cooling (#1316) — MODEL, the one StarCitizenWiki publishes (its vehicle API
// `cooling.used_segments_*_grouped`, checked on Gladius, Avenger Titan and
// Nomad, LIVE 4.10.3):
//   coolant used  = Σ coolant users' assigned segments × band modifier
//                   (shields, radar, life support, quantum drive, tractor:
//                   `coolantUser`) + the reactor's load (every segment it
//                   delivers, weapons, coolers and flight controller included).
//                   A non-zero stated `coolant.consume` replaces the segment
//                   count of its own item (VNCL Mauler set); a loadout whose
//                   consumers state their draws skips the derived reactor term.
//   coolant made  = Σ online coolers' `coolant.generate` × the band modifier of
//                   the state their assigned segments reach (`powerRanges`:
//                   Bracer 1 → 0.70, 2 → 0.85, 3 → 1.0), the same band rule the
//                   shield regen follows (codex-power-effects P3); without
//                   ranges in the data it follows its segments linearly. A
//                   cooler below its minimum is off and makes nothing.
//   cooler IR     = Σ online coolers' ir.nominal × used / made — the IR rises
//                   with the load and passes the nominal above 100 %.

/** `thruster` is carried but never counted: a thruster draws no segment in the
 * data and emits with throttle, which no allocation describes (the wiki leaves
 * them out as well). */
export type EmModelRole = 'powerPlant' | 'shield' | 'quantum' | 'cooler' | 'consumer' | 'thruster';

export type EmModelScenario = 'idle' | 'max' | 'quantum';

export interface EmModelItem {
  role: EmModelRole;
  /** full consumed segments at maximum allocation, count already folded in. */
  segments: number;
  /** minimumConsumptionFraction, 0..1. */
  minFraction: number;
  /** generated segments (reactors), count folded in. */
  generateSegments: number;
  /** em.nominal × count — the value at FULL allocation. */
  em: number;
  /** ir.nominal × count — the value at FULL allocation. */
  ir: number;
  /** identical units folded into this item (bands and minimums are per unit); default 1. */
  count?: number;
  /** coolant.generate × count at full allocation (coolers); 0/absent = none stated. */
  coolantGenerate?: number;
  /** a stated non-zero coolant.consume × count; replaces the segment count as this item's coolant use. */
  coolantConsume?: number;
  /** this item's segments draw coolant (shields, radar, life support, quantum, tractor). */
  coolantUser?: boolean;
  /** `powerRanges` per unit, sorted by start (empty / absent = modifier 1). */
  bands?: readonly PowerBand[];
}

/** One `powerRanges` entry: from `start` segments on, the item runs at `modifier`. */
export interface PowerBand {
  start: number;
  modifier: number;
}

/** The modifier at `assigned` segments: highest band start ≤ assigned (P3). */
export function bandModifier(bands: readonly PowerBand[] | undefined, assigned: number): number {
  if (!bands || bands.length === 0) return 1;
  let m: number | null = null;
  for (const b of bands) if (b.start <= assigned + 1e-9) m = b.modifier;
  return m ?? bands[0].modifier;
}

export interface EmModelResult {
  em: number;
  ir: number;
  /** consumed segments in this scenario (what the reactor has to deliver). */
  load: number;
  /** generated segments available. */
  capacity: number;
  /** coolant drawn (cooling model, #1316); null when no cooler states its output. */
  coolantUsed: number | null;
  /** coolant the online coolers make; null when no cooler states its output. */
  coolantMade: number | null;
}

/** ⌈S × minFraction⌉ with the extractor's float noise (0.4000000059…) removed. */
export function minimumSegments(segments: number, minFraction: number): number {
  if (segments <= 0) return 0;
  if (minFraction >= 1) return segments;
  return Math.max(0, Math.ceil(segments * minFraction - (5e-5 * segments + 1e-9)));
}

/** An emission at `assigned` of `segments`: linear, flat when there is no draw or the item cannot throttle. */
export function scaledSignature(nominal: number, segments: number, assigned: number, minFraction = 0): number {
  if (segments <= 0 || minFraction >= 1) return assigned > 0 || segments <= 0 ? nominal : 0;
  return (nominal * Math.min(assigned, segments)) / segments;
}

function assignedSegments(item: EmModelItem, scenario: EmModelScenario): number | null {
  switch (item.role) {
    case 'shield':
      return scenario === 'max' ? item.segments : null;
    case 'quantum':
      return scenario === 'quantum' ? item.segments : null;
    case 'cooler':
    case 'consumer':
      return scenario === 'idle' ? minimumSegments(item.segments, item.minFraction) : item.segments;
    default:
      return null;
  }
}

export function emModel(
  items: readonly EmModelItem[],
  scenario: EmModelScenario,
  armor: { em: number; ir: number } | null = null,
): EmModelResult {
  return emModelAssigned(
    items.map((item) => ({ item, assigned: assignedSegments(item, scenario) })),
    armor,
  );
}

/** The model at an explicit allocation: `assigned` segments per item, null = off.
 * Reactors and thrusters ignore `assigned` (load-driven / never counted). */
export function emModelAssigned(
  entries: readonly { item: EmModelItem; assigned: number | null }[],
  armor: { em: number; ir: number } | null = null,
): EmModelResult {
  const items = entries.map((e) => e.item);
  const cooling = items.some((i) => i.role === 'cooler' && (i.coolantGenerate ?? 0) > 0);
  let em = 0;
  let ir = 0;
  let load = 0;
  let used = 0;
  let made = 0;
  let coolerIr = 0;
  for (const { item, assigned } of entries) {
    if (item.role === 'powerPlant' || item.role === 'thruster') continue;
    const s = assigned;
    if (s === null) continue; // switched off in this scenario
    load += s;
    em += scaledSignature(item.em, item.segments, s, item.minFraction);
    const count = Math.max(1, item.count ?? 1);
    const perUnit = s / count;
    if ((item.coolantConsume ?? 0) > 0 && item.role === 'cooler') {
      used += item.segments > 0 ? (item.coolantConsume! * Math.min(s, item.segments)) / item.segments : item.coolantConsume!;
    }
    if (item.role === 'cooler' && cooling) {
      const unitSegments = item.segments / count;
      const online = unitSegments <= 0 || (perUnit > 0 && perUnit + 1e-9 >= minimumSegments(unitSegments, item.minFraction));
      if (online) {
        // No `powerRanges` in the data → the output follows the segments linearly.
        const factor = item.bands && item.bands.length > 0
          ? bandModifier(item.bands, perUnit)
          : unitSegments > 0 ? Math.min(1, perUnit / unitSegments) : 1;
        made += (item.coolantGenerate ?? 0) * factor;
        coolerIr += item.ir;
      }
      continue;
    }
    ir += scaledSignature(item.ir, item.segments, s, item.minFraction);
    if ((item.coolantConsume ?? 0) > 0) {
      used += item.segments > 0 ? (item.coolantConsume! * Math.min(s, item.segments)) / item.segments : item.coolantConsume!;
    } else if (item.coolantUser) {
      used += Math.min(s, item.segments) * bandModifier(item.bands, perUnit);
    }
  }
  const plants = items.filter((i) => i.role === 'powerPlant');
  const capacity = plants.reduce((sum, p) => sum + p.generateSegments, 0);
  if (capacity > 0) {
    const share = Math.min(load, capacity) / capacity;
    for (const p of plants) {
      em += p.em * share;
      ir += p.ir * share;
    }
    // The reactor cools every segment it delivers — unless it states its own
    // coolant draw (VNCL Mauler set), which then counts at its load share. A
    // loadout whose consumers state their draws is read as stated: the
    // derived reactor term would count the same heat twice.
    const stated = plants.reduce((sum, p) => sum + (p.coolantConsume ?? 0), 0);
    const consumersState = items.some((i) => i.role !== 'powerPlant' && (i.coolantConsume ?? 0) > 0);
    used += stated > 0 ? stated * share : consumersState ? 0 : load;
  }
  if (cooling && made > 0) ir += coolerIr * (used / made);
  const r = (v: number) => Math.round(v);
  return {
    em: r(em * (armor?.em ?? 1)),
    ir: r(ir * (armor?.ir ?? 1)),
    load,
    capacity,
    coolantUsed: cooling ? used : null,
    coolantMade: cooling ? made : null,
  };
}

/** KPI keys whose values come from this model (labelled "model" in the UI). */
const MODEL_KPI_KEYS: ReadonlySet<string> = new Set(['ir', 'emIdle', 'emLoad', 'emMax', 'emQuantum']);

/** The tooltip key for a model value — takes a KpiKey or a label key ending in one. */
export function modelHintKey(key: string): string | null {
  return MODEL_KPI_KEYS.has(key.slice(key.lastIndexOf('.') + 1)) ? 'codex.kpi.modelHint' : null;
}
