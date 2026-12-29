// Energy model for the ship page's power dock (MASTER §8 / §8a).
// -----------------------------------------------------------------------------
// PURE DOMAIN MODULE — no Angular, no templates, no i18n strings (label KEYS
// only). Everything here is derived from the extractor's flat
// `ItemResourceComponentParams` stats group (see codex.types.ts). The hard rule
// of this codebase applies: a number the game files do not carry comes back
// `null` / a gap key, NEVER a zero and never an estimate.
//
// ── The formulas, in one place ────────────────────────────────────────────────
// F1  Group DEMAND and CAPACITY (segments the group can occupy at full tilt)
//        demand(g)   = Σ_items ( consumeSegments × count
//                              + consumeUnits × count / STANDARD_UNITS_PER_SEGMENT )
//        capacity(g) = ceil( demand(g) − 1e-6 )
//     Items that draw `SStandardResourceUnit` power (weapons: 1.0 units each)
//     occupy no whole segment on their own. Their units are converted with the
//     SAME constant the per-module stat sheet and the swap picker print
//     (4/3 units = 1 segment, `codex.types.ts`), summed over the WHOLE group
//     and rounded UP once — three 1.0-unit repeaters demand 2.25 segments and
//     occupy 3 pips; a single one demands 0.75 and occupies 1. `demand` is the
//     exact figure (the tooltip prints it), `capacity` the pip count.
// F2  Group MINIMUM (the gold pips)
//        min(g) = ceil( Σ_items ( consumeSegments × minFraction × count ) − 1e-6 )
//     `minFraction` is stored rounded to 4 dp, so 3 × 0.6667 = 2.0001 would ceil
//     to 3 without the epsilon (R6). Standard-unit consumers carry no
//     `minimumConsumptionFraction`, so a group made only of them has minimum 0.
// F3  Reactor budget
//        budget = Σ_items ( generateSegments × count )        [power plants]
//     `null` when no item in the loadout generates power → the sheet reports
//     `available:false` with `codex.energy.gap.noReactorData`.
// F1b ALLOCATION — the distribution (R1). Capacity is what a group WANTS, the
//     reactor decides what it GETS. Σ allocated is never allowed to exceed the
//     budget, because the dock prints `used / total` and `17 / 14 Seg` is a lie:
//       1. every eligible group (has a channel in this mode, not cut) is seeded
//          with its minimum (F2);
//       2. the remainder `budget − Σ minimum` is handed out in
//          POWER_GROUP_ORDER — weapons first — in WHOLE segments, each group
//          capped at its capacity, until the budget is spent;
//       3. `stealth` skips step 2 entirely: minimums only;
//       4. if `Σ minimum > budget` the sheet flips `overBudget:true`,
//          `ready:false`, `codex.energy.readiness.no` and LEAVES the groups at
//          their minimum — the dock then prints a deficit instead of hiding it.
// F1c PINS — the pilot's own levels (admin feedback 590230e3). Clicking pip N
//     of a group pins that group at EXACTLY N segments (`levels`). A pin
//     overrides steps 1–2 for its own group and nothing else: the auto groups
//     are dealt as if the pin did not exist, so lowering a pin frees exactly
//     its segments (like a cut). Raising one claims only what is FREE — the
//     pin stops at the reactor's supply (#351: "Energie kann mehr als möglich
//     eingestellt werden"), never a silent trim of a neighbour and never
//     `16 / 14 Seg`. A pin below the group's minimum is allowed and flagged
//     `belowMinimum` (the pilot asked for it; the dock says what it costs).
//     Pins are draft state next to the cuts; a preset or reset clears them.
// F1d COOLER UNITS — the admin's 2026-09-14 reply on 590230e3: "Kühler müssen
//     aber mehrere sein … bitte auch 2 Stück anzeigen und nicht zusammen-
//     rechnen." In the game's power management every cooler is its own item,
//     so the `coolers` GROUP is not one column: each installed cooler unit is
//     a column of its own (`cooler1`, `cooler2`, … in hardpoint order) with
//     its own demand, minimum, pips, pin and cut. The other seven groups stay
//     one column each. A ship without any cooler keeps ONE empty `coolers`
//     column ("—") so the row never shifts (admin, 2026-09-10). Cuts and pins
//     are therefore keyed by COLUMN (`PowerColumnKey`), not by group; the
//     surplus priority (F1b step 2) walks the columns in dock order, so the
//     first cooler fills before the second. The ship-wide coolant balance (F4)
//     is untouched — it is a balance, not a column.
// F4  Coolant — the in-game cooling USAGE (#352: "100% Kühlleistung gegeben
//     und man nutzt wie viel? 130% ist 30% zu wenig"):
//        assigned(item) = segments × allocated(column) / demand(column)
//                      (0 when the column is cut or has no channel; full for
//                      an idle column and for the power plants)
//        used    = Σ coolant users' assigned × band modifier + reactor load
//        total   = Σ online coolers' coolant.generate × band modifier
//        percent = round(used / total × 100)   — > 100 % = not enough cooling
//     The cooling model of codex-em-model.ts (#1316) does the sum. The band
//     modifier is the item's own `powerRanges` step (Bracer: 1 segment → 0.70,
//     2 → 0.85, 3 → 1.0); only a cooler without ranges in the data follows its
//     segments linearly, and one below its minimum is off. The loadout card of
//     a cooler prints the same product (P7 of codex-power-effects.ts).
// F5  Signatures
//        EM/IR = the EM model at the current allocation (codex-em-model.ts,
//        #967): item = nominal × assigned / full segments, reactor follows load
//     "powered" = the item's group is neither cut nor unavailable in the active
//     flight mode. The cross-section (CS) is hull geometry and NEVER changes
//     with the allocation (B-C3).
//
// Presets: `auto` = minimums first, then the surplus by group order (F1b);
// `stealth` = the lowest-EM state the pilot would fly (#352, see
// `stealthPowerState`): weapons, shields, quantum, tractor, radar and life
// support cut, the drive at its lowest usable level, the coolers at the least
// that keeps cooling usage ≤ 100 % (F4); `reset` = auto, no cuts, SCM.
// Flight modes: SCM gives the quantum drive no channel; NAV powers the quantum
// drive and drops the shield channel (B-C4, tooltip part-07:253). If a build
// carries no per-state data at all we still apply that channel rule — it is a
// game rule, not a number — but we never invent per-mode magnitudes.

import { findStat } from '../hangar/loadout-stats';
import { EmModelItem, EmModelRole, PowerBand, emModel, emModelAssigned } from './codex-em-model';
import { ArmorSignalMultipliers, armorSignalMultipliers, crossSectionAxes, findArmorPayload } from './codex-loadout-stats';
import type { KpiSheet } from './codex-loadout-stats';
import type { SummaryOccupant } from './ship-summary-panels';
import {
  RESOURCE_STATS_GROUP,
  STANDARD_UNITS_PER_SEGMENT,
  resolveResourceState,
  resourceKey,
} from './codex.types';

/** The extractor `schema_version` the energy model needs (schema 3 added the
 * flat `ItemResourceComponentParams` group). A build below this cannot be
 * modelled — the sheet reports `available:false` + `reExtractPending`. */
export const POWER_REQUIRED_SCHEMA = 3;

// ── groups ───────────────────────────────────────────────────────────────────

export type PowerGroup =
  | 'weapons'
  | 'shields'
  | 'thrusters'
  | 'coolers'
  | 'radar'
  | 'life'
  | 'quantum'
  | 'tractor';

/**
 * Dock column order AND surplus priority (F1b step 2). The admin fixed the
 * order on 2026-09-10 (feedback 590230e3): Waffen, Antriebe, Schilde, Quantum,
 * Tractor, Radar, Lebenserhaltung, Kühlung. Every group renders in this order
 * on every ship — an absent group keeps its (empty) column so the row never
 * shifts between ships.
 */
export const POWER_GROUP_ORDER: readonly PowerGroup[] = [
  'weapons',
  'thrusters',
  'shields',
  'quantum',
  'tractor',
  'radar',
  'life',
  'coolers',
] as const;

const GROUP_BY_KEY = new Map<string, PowerGroup>(POWER_GROUP_ORDER.map((g) => [g, g]));

/**
 * One installed cooler unit's column key (F1d): `cooler1`, `cooler2`, … in
 * hardpoint order. Digits only after the word, so the key still contains no
 * `-`, `~` or `.` and rides in the `pw` URL param unescaped (R10).
 */
export type CoolerUnitKey = `cooler${number}`;

/**
 * What a dock COLUMN is keyed by — and therefore what cuts and pins index
 * (F1d). Seven groups are one column each under their group key; the coolers
 * group contributes one `CoolerUnitKey` per installed unit, or the plain
 * `coolers` key for the single empty column of a ship without coolers.
 */
export type PowerColumnKey = PowerGroup | CoolerUnitKey;

export function coolerUnitKey(unit: number): CoolerUnitKey {
  return `cooler${unit}`;
}

/** `cooler2` → 2; anything else (including the group key `coolers`) → null. */
export function parseCoolerUnit(key: string): number | null {
  const m = /^cooler([1-9]\d*)$/.exec(key);
  return m ? Number(m[1]) : null;
}

export function isPowerColumnKey(key: string): key is PowerColumnKey {
  return GROUP_BY_KEY.has(key) || parseCoolerUnit(key) !== null;
}

/** How many cooler columns a loadout renders: one per installed unit (F1d). */
export function coolerUnitCount(occupants: readonly SummaryOccupant[]): number {
  return occupants
    .filter((o) => classifyPowerGroup(o) === 'coolers')
    .reduce((n, o) => n + Math.max(1, o.count || 1), 0);
}

/** Pilot-pinned allocation per column (F1c) — absent = auto. */
export type PowerLevels = Readonly<Partial<Record<PowerColumnKey, number>>>;

export type FlightMode = 'scm' | 'nav';
export type PowerPreset = 'auto' | 'stealth';
/**
 * Where the energy dock sits. The concept authored three (links / mittig /
 * rechts) as the horizontal alignment of a dock that is ALWAYS bottom-sticky;
 * `inline` is the PO's addition on 2026-09-06 — the dock stops sticking and
 * rides in the page flow for anyone who does not want a floating panel.
 */
/**
 * Where the energy dock sits. `left`/`center`/`right` float at the bottom of
 * the page frame; `edgeLeft`/`edgeRight` ride fixed in the free screen margin
 * beside the frame (falling back to `left`/`right` where that margin is too
 * narrow); `analysis` puts it into the Analyse column at a slot the pilot
 * picks; `inline` lets it ride the flow at the end of the page.
 */
export type DockPosition = 'left' | 'center' | 'right' | 'edgeLeft' | 'edgeRight' | 'analysis' | 'inline';

/** Every dock position, in the order the picker shows them. */
export const DOCK_POSITIONS: readonly DockPosition[] = ['edgeLeft', 'left', 'center', 'right', 'edgeRight', 'analysis', 'inline'];

/**
 * Occupant → power group. Three ordered signals, most reliable first:
 *   1. codex entity kind — anything the extract calls a `weapon` is a weapon;
 *   2. `ComponentPayload.kind` (PowerPlant/Shield/Cooler/QuantumDrive/Thruster);
 *   3. the module section the port was bucketed into, then finally the port /
 *      attach-type name (radar, life support, tractor beam and the flight
 *      controller have no dedicated ComponentKind, so the port name is the
 *      only handle the data gives us).
 * Power plants map to NO group: they fund the budget, they do not spend it.
 * Anything unrecognised returns `null` and is excluded from the dock entirely
 * rather than being dumped into a catch-all column.
 */
export function classifyPowerGroup(occupant: SummaryOccupant): PowerGroup | null {
  const payload = occupant.payload as
    | { entityKind?: string; kind?: string; attachType?: string; subType?: string; className?: string }
    | null
    | undefined;
  if (!payload) return null;

  const entityKind = payload.entityKind ?? occupant.kind ?? '';
  if (entityKind === 'weapon') {
    const hay = `${payload.className ?? ''} ${payload.subType ?? ''} ${payload.attachType ?? ''}`.toLowerCase();
    if (hay.includes('tractor') || hay.includes('tow')) return 'tractor';
    return 'weapons';
  }

  const kind = (payload.kind ?? '').trim();
  switch (kind) {
    case 'PowerPlant':
      return null;
    case 'Shield':
      return 'shields';
    case 'Cooler':
      return 'coolers';
    case 'QuantumDrive':
      return 'quantum';
    case 'Thruster':
      return 'thrusters';
    case 'Radar':
      // #842: radars are components since uploader 0.70.0.
      return 'radar';
    default:
      break;
  }

  switch (occupant.section) {
    case 'weapons':
    case 'remoteTurrets':
    case 'mannedTurrets':
    case 'missiles':
      return 'weapons';
    case 'shields':
      return 'shields';
    case 'coolers':
      return 'coolers';
    case 'quantum':
      return 'quantum';
    case 'radar':
      return 'radar';
    case 'lifeSupport':
      return 'life';
    case 'powerPlants':
      return null;
    default:
      break;
  }

  const hay = `${payload.className ?? ''} ${payload.attachType ?? ''} ${payload.subType ?? ''}`.toLowerCase();
  if (hay.includes('radar') || hay.includes('scanner') || hay.includes('ping')) return 'radar';
  if (hay.includes('life') || hay.includes('oxygen')) return 'life';
  if (hay.includes('tractor') || hay.includes('towing')) return 'tractor';
  // Feedback #227, probed against LIVE 4.9: the thrusters themselves carry a
  // resource group without any Power consumption — the "Antriebe" draw sits
  // on the ship's FlightController item (`Controller_Flight_<Hull>`, e.g. the
  // RAFT's pulls 6 segments). Its port is airframe furniture
  // (`hardpoint_controller_flight` → `structure`), so without this line the
  // group would always read "—".
  if (hay.includes('flightcontroller') || hay.includes('controller_flight')) return 'thrusters';
  if (hay.includes('thruster') || hay.includes('maneuver')) return 'thrusters';
  if (hay.includes('quantum')) return 'quantum';
  return null;
}

// ── reading the resource stats group ─────────────────────────────────────────

function statsOf(payload: unknown): Record<string, Record<string, unknown>> | undefined {
  const s = (payload as { stats?: unknown } | null | undefined)?.stats;
  return s && typeof s === 'object' ? (s as Record<string, Record<string, unknown>>) : undefined;
}

// `hasResourceGroup` / `resourceStateNames` / `resolveResourceState` moved into
// `codex.types.ts` (the resource CONTRACT module) when the per-module stat
// sheet started reading the same group — importing them from here would have
// closed the cycle codex-power → codex-loadout-stats → codex-equipped-stats →
// codex-power. Re-exported so every existing import path keeps working (R8).
export { hasResourceGroup, resourceStateNames, resolveResourceState } from './codex.types';

function resourceStat(payload: unknown, field: string, state: string): number | null {
  const stats = statsOf(payload);
  if (!stats) return null;
  return findStat(stats, RESOURCE_STATS_GROUP, [resourceKey(field, state)]);
}

/** Everything the model reads off ONE occupant, already scaled by its count. */
export interface OccupantDraw {
  group: PowerGroup | null;
  count: number;
  /** the resource state the numbers were read from (R8); null = no group. */
  state: string | null;
  /** whole power segments consumed (SPowerSegmentResourceUnit) */
  consumeSegments: number;
  /** fractional standard units consumed (SStandardResourceUnit) */
  consumeUnits: number;
  /** whole power segments generated (reactors) */
  generateSegments: number;
  /** minimumConsumptionFraction, 0..1; 0 when the item carries none */
  minFraction: number;
  coolantConsume: number;
  coolantGenerate: number;
  /** SRU/s of shield regen produced (passive generators contribute too). */
  shieldGenerate: number;
  emNominal: number;
  irNominal: number;
  /** `powerRanges` per unit, sorted by start (P3 of codex-power-effects); empty when absent. */
  bands: PowerBand[];
  /** true when the item carries no ItemResourceComponentParams at all */
  missing: boolean;
}

/**
 * How many shield generators the game runs at once. Every further generator
 * is a RESERVE: its HP counts towards the pool, but it draws no power and does
 * not regenerate (erkul's "POOL HP ONLY"; SC Quick Guides "max 2 active, a 3rd
 * as reserve"; Scopique 4.5 "only two regenerate, the two with the lowest
 * power requirement"). Checked on erkul 4.10.3: Nomad 3× WEB → 2 active + 1
 * pool-only (4 shield pips, regen 820/s); Idris-M 2× Holdstrong → both active.
 * The game files carry no per-ship field for it, so this is a game RULE.
 */
export const MAX_ACTIVE_SHIELD_GENERATORS = 2;

/**
 * Mark the shield generators beyond {@link MAX_ACTIVE_SHIELD_GENERATORS} as
 * reserve (`passive: true`). Kept active: the ones with the LOWEST power
 * requirement, ties in hardpoint order. A generator the hardpoint already
 * flags passive stays passive and does not count towards the two. Expects one
 * occupant per hardpoint (count 1) — a grouped occupant is split first.
 * Returns the input unchanged when nothing is marked.
 */
export function withReserveShields(occupants: readonly SummaryOccupant[]): readonly SummaryOccupant[] {
  const units: { idx: number; segments: number }[] = [];
  const expanded: SummaryOccupant[] = [];
  for (const o of occupants) {
    const count = Math.max(1, o.count || 1);
    const isShield = classifyPowerGroup(o) === 'shields';
    if (!isShield || count === 1) {
      expanded.push(o);
    } else {
      for (let i = 0; i < count; i++) expanded.push({ ...o, count: 1 });
    }
  }
  expanded.forEach((o, idx) => {
    if (classifyPowerGroup(o) !== 'shields' || !o.payload || o.passive === true) return;
    const d = occupantDraw(o);
    if (d.missing) return;
    const segments = d.consumeSegments + d.consumeUnits / STANDARD_UNITS_PER_SEGMENT;
    if (segments <= 0) return;
    units.push({ idx, segments });
  });
  if (units.length <= MAX_ACTIVE_SHIELD_GENERATORS) return expanded.length === occupants.length ? occupants : expanded;
  const keep = new Set(
    [...units]
      .sort((a, b) => a.segments - b.segments || a.idx - b.idx)
      .slice(0, MAX_ACTIVE_SHIELD_GENERATORS)
      .map((u) => u.idx),
  );
  return expanded.map((o, idx) =>
    units.some((u) => u.idx === idx) && !keep.has(idx) ? { ...o, passive: true } : o,
  );
}

/** Read one occupant's resource draw. Absent fields read as 0, but `missing`
 * records that the item had no resource group at all so the sheet can tell
 * "genuinely draws nothing" from "the extract never looked". */
export function occupantDraw(occupant: SummaryOccupant, state?: string): OccupantDraw {
  const p = occupant.payload;
  const count = Math.max(1, occupant.count || 1);
  const resolved = state ?? resolveResourceState(p);
  const read = (f: string): number | null =>
    resolved === null ? null : resourceStat(p, f, resolved);
  const fields = {
    consumeSegments: read('power.consumeSegments'),
    consumeUnits: read('power.consumeUnits'),
    generateSegments: read('power.generateSegments'),
    minFraction: read('power.minFraction'),
    coolantConsume: read('coolant.consume'),
    coolantGenerate: read('coolant.generate'),
    shieldGenerate: read('shield.generate'),
    emNominal: read('em.nominal'),
    irNominal: read('ir.nominal'),
  };
  const missing = resolved === null || Object.values(fields).every((v) => v === null);
  // A reserve shield generator (passive hardpoint or beyond the active two)
  // is off the grid: no power, no coolant, no regen, no emission.
  if (occupant.passive === true && classifyPowerGroup(occupant) === 'shields') {
    fields.consumeSegments = 0;
    fields.consumeUnits = 0;
    fields.coolantConsume = 0;
    fields.shieldGenerate = 0;
    fields.emNominal = 0;
    fields.irNominal = 0;
  }
  return {
    group: classifyPowerGroup(occupant),
    count,
    state: resolved,
    consumeSegments: (fields.consumeSegments ?? 0) * count,
    consumeUnits: (fields.consumeUnits ?? 0) * count,
    generateSegments: (fields.generateSegments ?? 0) * count,
    minFraction: fields.minFraction ?? 0,
    coolantConsume: (fields.coolantConsume ?? 0) * count,
    coolantGenerate: (fields.coolantGenerate ?? 0) * count,
    shieldGenerate: (fields.shieldGenerate ?? 0) * count,
    emNominal: (fields.emNominal ?? 0) * count,
    irNominal: (fields.irNominal ?? 0) * count,
    bands: readBands(read),
    missing,
  };
}

/** `powerRanges.{low,medium,high}.{start,modifier}`, sorted by start. */
function readBands(read: (f: string) => number | null): PowerBand[] {
  const out: PowerBand[] = [];
  for (const name of ['low', 'medium', 'high']) {
    const start = read(`powerRanges.${name}.start`);
    const modifier = read(`powerRanges.${name}.modifier`);
    if (start !== null && modifier !== null && modifier > 0) out.push({ start, modifier });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * THE shared passive rule (R2). A shield generator whose resource state draws
 * neither whole segments nor standard units is the ship's PASSIVE unit: it is
 * "nicht am Netz", contributes its shield HP and its EM signature, and costs
 * the reactor nothing. Both the dock (this module) and the fold preview
 * (`codex-fold-preview` re-exports this very symbol) use this one function —
 * counting the passive generator as a consumer inflated the Nomad's 3-slot
 * shield bay to 6 segments of capacity instead of 4.
 *
 * Decided from the resource data, never from the port NAME. Without resource
 * data we cannot claim "passive", so the answer is `false` — unless the
 * hardpoint itself is flagged as hidden from the pilot (`occupant.passive`,
 * read from the port definition's `invisible` flag by the detail page), which
 * is the one other honest signal the game files carry (4263fed1).
 */
export function isPassiveShield(occupant: SummaryOccupant): boolean {
  if (occupant.passive === true) return true;
  const draw = occupantDraw(occupant);
  if (draw.missing) return false;
  return draw.consumeSegments === 0 && draw.consumeUnits === 0;
}

// ── sheet shapes ─────────────────────────────────────────────────────────────

export type PowerPipKind = 'on' | 'min' | 'empty';

export interface PowerPip {
  kind: PowerPipKind;
  /** The allocated count, printed on the topmost occupied pip only. */
  numeral: number | null;
}

export type PowerGroupState =
  /** drawing power right now */
  | 'active'
  /** cut by the user */
  | 'off'
  /** has hardware but draws nothing until used (tractor beam) */
  | 'idle'
  /** no channel in the active flight mode (quantum in SCM, shields in NAV) */
  | 'noChannel'
  /** the ship has no item in this group at all */
  | 'absent';

export interface PowerGroupRow {
  /** the group this column belongs to — `coolers` for every cooler unit. */
  group: PowerGroup;
  /** the column's own identity: what cuts, pins and DOM ids are keyed by (F1d). */
  key: PowerColumnKey;
  /** 1-based hardpoint index of a cooler unit; null for the seven group columns
   * and for the empty `coolers` placeholder of a ship without coolers. */
  unit: number | null;
  labelKey: string;
  /** interpolation params for `labelKey` / `tooltipTitleKey` (`{ n }` on a
   * cooler unit); undefined for the plain group labels. */
  labelParams?: Readonly<Record<string, number>>;
  /** the tooltip's heading — the group label itself (the designer authored no
   * separate `.title` string; the body lives under a FLAT tooltip key). */
  tooltipTitleKey: string;
  /** `codex.energy.tooltip.<groupSlug>` — flat, body only (R4). */
  tooltipBodyKey: string;
  /** segments the reactor actually gave this group (0 when cut/no channel). */
  allocated: number;
  /** gold floor (F2) — the group cannot run below this. */
  minimum: number;
  /** what the group would draw at full tilt (F1) = the pip stack length. */
  capacity: number;
  /** the exact segments the equipped items ask for (F1), before the ceil —
   * 2.25 for three 1.0-unit repeaters. What the tooltip prints as "Bedarf". */
  demand: number;
  /** the pilot pinned this group's level by clicking a pip (F1c). */
  pinned: boolean;
  /** running below its gold floor (only a pin can do that). */
  belowMinimum: boolean;
  pips: PowerPip[];
  state: PowerGroupState;
  /** i18n key for the text under the pips (`aus`, `—`, `0`, or the numeral). */
  stateLabelKey: string | null;
  cut: boolean;
  /** how many hardpoints/items feed this group. */
  items: number;
}

export type PowerFactKey = 'ir' | 'em' | 'crossSection' | 'coolant';

export interface PowerFact {
  key: PowerFactKey;
  /** the authored label key — the component NEVER builds one from `key` (R4). */
  labelKey: string;
  /** the authored ⓘ body key. */
  tooltipKey: string;
  value: number | null;
  /** value under the PREVIOUS allocation this sheet was diffed against. */
  previous: number | null;
  /** current − previous; null when unchanged or when either side is a gap —
   * a fact with `delta:null` renders NO chip (R9: with the live data a weapons
   * cut moves neither EM nor IR nor the cooling load). */
  delta: number | null;
  /** Inside the dock a rising signature/heat load is bad (MASTER §12). */
  lowerIsBetter: boolean;
  gapKey: string | null;
}

export interface PowerSheet {
  /** false when the build carries no reactor data — render gaps, not zeros. */
  available: boolean;
  gapKeys: string[];
  mode: FlightMode;
  preset: PowerPreset;
  /** cut COLUMNS — a cooler unit is cut under its own `cooler<n>` key (F1d). */
  cutGroups: ReadonlySet<PowerColumnKey>;
  /** the pins it was dealt with (F1c), so another loadout can be read under the same dock state. */
  levels?: PowerLevels | null;
  /** Σ generated segments (F3), null when nothing generates. */
  budgetTotal: number | null;
  /** Σ allocated segments over all groups — never greater than `budgetTotal`. */
  budgetUsed: number;
  /** Σ of every eligible group's minimum — what the ship needs just to run. */
  budgetMinimum: number;
  /** true when `budgetMinimum > budgetTotal` — the reactor cannot even hold
   * the minimums. Allocations then stay at the floor so the dock prints the
   * deficit honestly instead of silently trimming a group (R1). A pin can no
   * longer cause it: pins only claim what is free (F1c, #351). */
  overBudget: boolean;
  groups: PowerGroupRow[];
  facts: PowerFact[];
  /** `stalled` = heat is made but no installed cooler runs: the load has no
   * percentage (nothing to divide by) and the ship overheats. */
  coolant: { used: number | null; total: number | null; percent: number | null; stalled?: boolean };
  /** true when the reactor can hold every group's minimum and coolant suffices. */
  ready: boolean;
  readinessKey: string;
  /** the pilot CUT the weapons group. Not "weapons got 0 segments": a
   * ballistic-only or resource-less weapons group legitimately allocates 0 and
   * must never zero the DPS (R3). */
  weaponsCut: boolean;
  /** The hull armor's signal factors already folded into the IR / EM /
   * cross-section facts (#242 follow-up); null when the loadout carries no
   * armor with signal data — the facts are then the raw component sum. */
  armorSignal?: ArmorSignalMultipliers | null;
}

export interface PowerSheetInput {
  occupants: readonly SummaryOccupant[];
  /** ship-level whitelisted stats — the cross-section lives here. */
  shipStats?: Record<string, Record<string, unknown>> | null;
  /** the loaded build's `schema_version`; below {@link POWER_REQUIRED_SCHEMA}
   * the sheet is unavailable with `codex.energy.gap.reExtractPending` (R5). */
  schemaVersion?: number | null;
  mode?: FlightMode;
  preset?: PowerPreset;
  /** cut columns — group keys, or `cooler<n>` for one cooler unit (F1d). */
  cutGroups?: Iterable<PowerColumnKey>;
  /** pilot-pinned levels per column (F1c); a cut column's pin is dormant. */
  levels?: PowerLevels | null;
  /** the allocation the facts' deltas are measured against (usually the last sheet). */
  previous?: PowerSheet | null;
}

const GROUP_LABEL: Readonly<Record<PowerGroup, string>> = {
  weapons: 'codex.energy.group.weapons',
  shields: 'codex.energy.group.shields',
  thrusters: 'codex.energy.group.thrusters',
  coolers: 'codex.energy.group.coolers',
  radar: 'codex.energy.group.radar',
  life: 'codex.energy.group.lifeSupport',
  quantum: 'codex.energy.group.quantum',
  tractor: 'codex.energy.group.tractor',
};

/** One cooler unit's column label — `{ n }` is its hardpoint index (F1d). */
const COOLER_UNIT_LABEL = 'codex.energy.group.coolerUnit';

/** Flat tooltip bodies — same slug set as the labels (`life` → `lifeSupport`). */
const GROUP_TOOLTIP: Readonly<Record<PowerGroup, string>> = {
  weapons: 'codex.energy.tooltip.weapons',
  shields: 'codex.energy.tooltip.shields',
  thrusters: 'codex.energy.tooltip.thrusters',
  coolers: 'codex.energy.tooltip.coolers',
  radar: 'codex.energy.tooltip.radar',
  life: 'codex.energy.tooltip.lifeSupport',
  quantum: 'codex.energy.tooltip.quantum',
  tractor: 'codex.energy.tooltip.tractor',
};

/** The authored label/tooltip keys per fact — note `coolant` → `coolingLoad`. */
const FACT_KEYS: Readonly<Record<PowerFactKey, { labelKey: string; tooltipKey: string }>> = {
  ir: { labelKey: 'codex.energy.fact.ir', tooltipKey: 'codex.energy.tooltip.ir' },
  em: { labelKey: 'codex.energy.fact.em', tooltipKey: 'codex.energy.tooltip.em' },
  crossSection: {
    labelKey: 'codex.energy.fact.crossSection',
    tooltipKey: 'codex.energy.tooltip.crossSection',
  },
  coolant: {
    labelKey: 'codex.energy.fact.coolingLoad',
    tooltipKey: 'codex.energy.tooltip.coolingLoad',
  },
};

/** Groups that have no channel in a given flight mode (B-C4). */
const NO_CHANNEL: Readonly<Record<FlightMode, readonly PowerGroup[]>> = {
  scm: ['quantum'],
  nav: ['shields'],
};

/** Groups that take their whole demand or nothing (quantum drive). */
export const ALL_OR_NOTHING: ReadonlySet<PowerGroup> = new Set<PowerGroup>(['quantum']);

/** Groups that sit at 0 until the pilot actually uses them (mock: `0`, not `aus`). */
const IDLE_GROUPS: ReadonlySet<PowerGroup> = new Set<PowerGroup>(['tractor']);

export function powerGroupHasChannel(group: PowerGroup, mode: FlightMode): boolean {
  return !NO_CHANNEL[mode].includes(group);
}

function pipStack(allocated: number, minimum: number, capacity: number): PowerPip[] {
  const pips: PowerPip[] = [];
  for (let i = 0; i < capacity; i++) {
    const occupied = i < allocated;
    const kind: PowerPipKind = occupied ? (i < minimum ? 'min' : 'on') : 'empty';
    pips.push({ kind, numeral: occupied && i === allocated - 1 ? allocated : null });
  }
  return pips;
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Plain ceil with a float-noise guard — for exact sums (standard units). */
function ceilUnits(n: number): number {
  return Math.ceil(n - 1e-6);
}

/**
 * `ceil` for a segments × minFraction product (R6). The extractor stores
 * `minimumConsumptionFraction` ROUNDED TO 4 dp, so two UltraFlow coolers read
 * 6 × 0.6667 = 4.0002 where the engine means exactly 4 — a naive ceil turns a
 * 4-segment floor into 5 and the dock claims the ship cannot idle. The stored
 * value is off by at most 5e-5, so the product is off by at most
 * `5e-5 × Σ segments`: subtract exactly that much before rounding up, and no
 * more, so a genuine 4.05 still ceils to 5.
 */
function ceilMinimum(product: number, segments: number): number {
  return Math.ceil(product - (5e-5 * Math.abs(segments) + 1e-9));
}

/** What ONE column wants and what it cannot go below, before distribution. */
export interface GroupDemand {
  group: PowerGroup;
  /** the column the demand belongs to — equals `group` except for cooler
   * units, which carry their own `cooler<n>` key (F1d). */
  key: PowerColumnKey;
  capacity: number;
  minimum: number;
  items: number;
  present: boolean;
}

/**
 * F1b — hand the reactor budget out. Exported so a spec (and a future "what if
 * I add a plant" preview) can exercise the distribution on its own.
 *
 * Contract: the result has one entry per demand, `min ≤ alloc ≤ capacity`, and
 * `Σ alloc ≤ budget` unless `Σ min > budget` — in which case every column sits
 * at its minimum and the caller reports `overBudget`. The surplus is handed
 * out in the ORDER OF `demands`, which the caller passes in dock order (group
 * order, cooler units in hardpoint order — F1d).
 */
export function distributePower(
  demands: readonly GroupDemand[],
  budget: number,
  preset: PowerPreset,
  levels: PowerLevels | null = null,
  cut: ReadonlySet<PowerColumnKey> = new Set(),
): Map<PowerColumnKey, number> {
  const out = new Map<PowerColumnKey, number>();
  for (const d of demands) out.set(d.key, Math.min(d.minimum, d.capacity));
  const minimums = demands.reduce((s, d) => s + Math.min(d.minimum, d.capacity), 0);
  if (preset !== 'stealth' && minimums < budget) {
    let remaining = budget - minimums;
    for (const d of demands) {
      if (remaining <= 0) break;
      const head = Math.max(0, d.capacity - (out.get(d.key) ?? 0));
      const give = ALL_OR_NOTHING.has(d.group) && head > remaining ? 0 : Math.min(head, remaining);
      if (give > 0) {
        out.set(d.key, (out.get(d.key) ?? 0) + give);
        remaining -= give;
      }
    }
  }
  // F1c — the pins go on LAST and touch only their own column: the auto deal
  // above is exactly what the pilot would get without the pin, so a pin
  // frees precisely its own difference. Lowering pins land first (they free
  // segments), then raising pins claim — but only what is still FREE: the
  // dock never lets the pilot set more than the reactor supplies (#351,
  // "Hier nur das was möglich ist"). A cut column holds nothing, so what it
  // freed is free for a pin; switching it back on trims the raised pins, not
  // the budget.
  const pins: { d: GroupDemand; pin: number }[] = [];
  for (const d of demands) {
    const raw = pinnedLevel(levels, d.key);
    if (raw === null) continue;
    const pin = ALL_OR_NOTHING.has(d.group) ? (raw > 0 ? d.capacity : 0) : Math.min(raw, d.capacity);
    pins.push({ d, pin });
  }
  for (const { d, pin } of pins) {
    if (pin <= (out.get(d.key) ?? 0)) out.set(d.key, pin);
  }
  if (minimums <= budget) {
    const used = (): number =>
      demands.reduce((s, d) => s + (cut.has(d.key) ? 0 : (out.get(d.key) ?? 0)), 0);
    for (const { d, pin } of pins) {
      const now = out.get(d.key) ?? 0;
      if (pin <= now) continue;
      const free = cut.has(d.key) ? pin - now : Math.max(0, budget - used());
      const give = Math.min(pin - now, free);
      if (ALL_OR_NOTHING.has(d.group) && give < pin - now) continue;
      out.set(d.key, now + give);
    }
  }
  return out;
}

/** A pin is a whole number ≥ 0; anything else (NaN, negative, absent) is "auto". */
export function pinnedLevel(levels: PowerLevels | null | undefined, key: PowerColumnKey): number | null {
  const v = levels?.[key];
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  return Math.floor(v);
}

/** A dock column before the numbers: which group, which unit, which draws. */
interface PowerColumn {
  key: PowerColumnKey;
  group: PowerGroup;
  unit: number | null;
  draws: OccupantDraw[];
}

/**
 * The dock's columns for a loadout, in dock order (F1d): the seven fixed
 * groups, then one column per installed cooler unit — or the single empty
 * `coolers` column when the ship has none. A cooler occupant collapsed to
 * `count: 2` is split back into two unit draws (each read at count 1), so
 * each unit carries exactly its own demand, minimum and signature.
 */
function powerColumns(occupants: readonly SummaryOccupant[]): PowerColumn[] {
  const columns: PowerColumn[] = [];
  const draws = occupants.map((o) => ({ occupant: o, draw: occupantDraw(o) }));
  for (const group of POWER_GROUP_ORDER) {
    const mine = draws.filter((d) => d.draw.group === group);
    if (group !== 'coolers') {
      columns.push({ key: group, group, unit: null, draws: mine.map((d) => d.draw) });
      continue;
    }
    let unit = 0;
    for (const { occupant, draw } of mine) {
      for (let i = 0; i < draw.count; i++) {
        unit += 1;
        columns.push({
          key: coolerUnitKey(unit),
          group,
          unit,
          draws: [occupantDraw({ ...occupant, count: 1 })],
        });
      }
    }
    if (unit === 0) columns.push({ key: 'coolers', group, unit: null, draws: [] });
  }
  return columns;
}

/**
 * The whole dock in one call. Deterministic and side-effect free — the caller
 * owns the mode/preset/cut signals and re-invokes on every change.
 */
export function computePowerSheet(input: PowerSheetInput): PowerSheet {
  const mode: FlightMode = input.mode ?? 'scm';
  const preset: PowerPreset = input.preset ?? 'auto';
  const cutGroups = new Set<PowerColumnKey>(input.cutGroups ?? []);
  const levels = input.levels ?? null;
  input = { ...input, occupants: withReserveShields(input.occupants) };
  const columns = powerColumns(input.occupants);
  // Every draw with the column it charges to: the power plants (group null)
  // charge to no column and always run; a cooler unit's draw charges to its
  // own `cooler<n>` column (F1d). The F4/F5 aggregates run over this list.
  const entries: { key: PowerColumnKey | null; draw: OccupantDraw }[] = [
    ...input.occupants
      .map((o) => occupantDraw(o))
      .filter((d) => d.group === null)
      .map((draw) => ({ key: null, draw })),
    ...columns.flatMap((c) => c.draws.map((draw) => ({ key: c.key, draw }))),
  ];
  const draws = entries.map((e) => e.draw);

  // R5 — a build below schema 3 has no resource group at all; say so once and
  // stop, rather than rendering a dock full of zeros.
  const schemaTooOld =
    input.schemaVersion != null && input.schemaVersion < POWER_REQUIRED_SCHEMA;

  // F3 — reactor budget.
  const generated = draws.reduce((sum, d) => sum + d.generateSegments, 0);
  const anyResourceData = draws.some((d) => !d.missing);
  const budgetTotal = !schemaTooOld && generated > 0 ? generated : null;

  const gapKeys: string[] = [];
  if (schemaTooOld || !anyResourceData) gapKeys.push('codex.energy.gap.reExtractPending');
  else if (budgetTotal === null) gapKeys.push('codex.energy.gap.noReactorData');

  // Per-group demand (F1/F2) — the passive shield generator draws nothing and
  // therefore adds NOTHING to its group's capacity (R2).
  const demands: GroupDemand[] = [];
  const rowMeta = new Map<PowerColumnKey, { hasChannel: boolean; cut: boolean; present: boolean }>();
  const rawDemand = new Map<PowerColumnKey, GroupDemand>();
  const exactDemand = new Map<PowerColumnKey, number>();

  for (const column of columns) {
    const { key, group } = column;
    const mine = column.draws;
    const segments = mine.reduce((s, d) => s + d.consumeSegments, 0);
    const units = mine.reduce((s, d) => s + d.consumeUnits, 0);
    // F1 — the per-item figure the stat sheet prints, summed, ceil'd once.
    const demand = round(segments + units / STANDARD_UNITS_PER_SEGMENT);
    const capacity = demand > 0 ? ceilUnits(demand) : 0;
    exactDemand.set(key, demand);
    // The quantum drive runs at full draw or not at all (the game spools it
    // only on its whole demand): its floor IS its capacity, so the dock can
    // never park it at 1 of 2 segments.
    const minimum = ALL_OR_NOTHING.has(group)
      ? capacity
      : Math.min(
          capacity,
          ceilMinimum(
            mine.reduce((s, d) => s + d.consumeSegments * d.minFraction, 0),
            segments,
          ),
        );
    const hasChannel = powerGroupHasChannel(group, mode);
    const cut = cutGroups.has(key);
    const present = mine.length > 0;
    rowMeta.set(key, { hasChannel, cut, present });
    // NOTE the cut is NOT part of the eligibility test: the distribution is
    // computed once per (mode, preset) so that cutting a column frees EXACTLY
    // that column's segments instead of silently re-dealing them to the next
    // one. `budgetUsed` therefore drops by the cut column's allocation, which
    // is the only reading of the dock a pilot can verify.
    const items = mine.reduce((s, d) => s + d.count, 0);
    if (present && hasChannel && capacity > 0) {
      demands.push({ group, key, capacity, minimum, items, present });
    }
    // stash the raw figures for the row build below
    rawDemand.set(key, { group, key, capacity, minimum, items, present });
  }

  // What the ship needs just to run: the minimums of the columns that are ON.
  const budgetMinimum = demands
    .filter((d) => !(rowMeta.get(d.key)?.cut ?? false))
    .reduce((s, d) => s + d.minimum, 0);
  const allocation = distributePower(demands, budgetTotal ?? 0, preset, levels, cutGroups);

  const groups: PowerGroupRow[] = [];
  let budgetUsed = 0;
  const poweredColumns = new Set<PowerColumnKey>();

  for (const column of columns) {
    const { key, group, unit } = column;
    const d = rawDemand.get(key)!;
    const meta = rowMeta.get(key)!;
    const allocated = meta.hasChannel && !meta.cut ? (allocation.get(key) ?? 0) : 0;
    // a pin only counts while it can act: the column is present, has a channel
    // in this mode, is not cut and has something to pin.
    const pinned =
      d.present && meta.hasChannel && !meta.cut && d.capacity > 0 && pinnedLevel(levels, key) !== null;

    let state: PowerGroupState;
    if (!d.present) state = 'absent';
    else if (!meta.hasChannel) state = 'noChannel';
    else if (meta.cut) state = 'off';
    else if (allocated === 0) state = IDLE_GROUPS.has(group) || d.capacity === 0 ? 'idle' : 'off';
    else state = 'active';

    const stateLabelKey =
      state === 'off'
        ? 'codex.energy.state.off'
        : state === 'noChannel'
          ? 'codex.energy.state.noChannel'
          : state === 'idle'
            ? 'codex.energy.state.idle'
            : state === 'absent'
              ? 'codex.energy.state.absent'
              : null;

    // A group with hardware but no measurable draw still shows one empty pip so
    // the column exists (mock: tractor beam / quantum in SCM).
    const capacity = Math.max(d.capacity, d.present ? 1 : 0);

    if (allocated > 0) {
      budgetUsed += allocated;
      poweredColumns.add(key);
    } else if (state === 'idle' && d.present) {
      // idle hardware still runs (0 segments) — its signature counts.
      poweredColumns.add(key);
    }

    // F1d — a cooler unit is labelled by its hardpoint index ("Kühler 2");
    // the seven group columns and the empty coolers placeholder keep the
    // group label.
    const labelKey = unit === null ? GROUP_LABEL[group] : COOLER_UNIT_LABEL;
    const labelParams = unit === null ? undefined : { n: unit };

    groups.push({
      group,
      key,
      unit,
      labelKey,
      labelParams,
      tooltipTitleKey: labelKey,
      tooltipBodyKey: GROUP_TOOLTIP[group],
      allocated,
      // the floor is a property of the HARDWARE, reported even when the group
      // is off; `state` is what the component styles the column by.
      minimum: meta.hasChannel ? d.minimum : 0,
      capacity,
      demand: exactDemand.get(key) ?? 0,
      pinned,
      belowMinimum: pinned && allocated < d.minimum,
      pips: pipStack(allocated, meta.hasChannel ? d.minimum : 0, capacity),
      state,
      stateLabelKey,
      cut: meta.cut,
      items: d.items,
    });
  }

  // R1 + F1c — the reactor cannot hold the floors, or the pilot pinned more
  // than it funds. Either way the header prints the deficit.
  const overBudget =
    budgetTotal !== null && (budgetMinimum > budgetTotal || budgetUsed > budgetTotal);

  // The ship's signature = what every POWERED component emits in its current
  // state (cooler IR/EM, power plant / shield / quantum EM, …), scaled by the
  // hull armor's signal factor — the same armor item the game multiplies the
  // emissions by (#242 follow-up: Eclipse 0.6, Centurion IR 0.4, Vanguard 1.334).
  const armorSignal = armorSignalMultipliers(findArmorPayload(input.occupants));
  // #967 — the CURRENT figure from the same EM model as idle / max / quantum:
  // each item gets its column's share (allocated / demanded) of its full
  // segments; cut or channel-less columns are off; the reactor follows the load.
  const columnShare = new Map<PowerColumnKey, number>();
  for (const g of groups) {
    columnShare.set(g.key, poweredColumns.has(g.key) ? (g.demand > 0 ? Math.min(1, g.allocated / g.demand) : 1) : -1);
  }
  // F4 — every item gets its column's share of the allocation. Without
  // a reactor budget there is no allocation to weigh by: the stated full-draw
  // figures stand (cut columns still drop out).
  const shareOf = (key: PowerColumnKey | null): number => {
    if (key === null) return 1;
    const share = columnShare.get(key) ?? 0;
    if (share < 0) return 0;
    return budgetTotal === null ? 1 : share;
  };
  // F4b — the cooling load, from the cooling model in codex-em-model.ts
  // (#1316): coolant users (shields, radar, life support, quantum, tractor)
  // draw their assigned segments × band modifier, the reactor cools every
  // segment it delivers, and each online cooler makes its stated output ×
  // the band modifier its pips reach. LIVE 4.10 states `coolant.consume` as
  // 0.0 on almost every consumer; a non-zero stated draw replaces its item's
  // segment count. Weighted like F4: each item gets its column's share,
  // cut columns are off, without a reactor budget everything runs full.
  const cooling = emModelAssigned(
    entries.map((e) => {
      const item = emModelItem(e.draw);
      if (e.key === null) return { item, assigned: item.segments };
      const share = shareOf(e.key);
      return { item, assigned: share > 0 ? item.segments * share : null };
    }),
  );
  const coolantUsedRaw = round(cooling.coolantUsed ?? 0);
  const coolantTotalRaw = round(cooling.coolantMade ?? 0);
  const hasCoolantData = draws.some((d) => d.coolantGenerate > 0);
  if (!hasCoolantData && anyResourceData && !schemaTooOld) {
    gapKeys.push('codex.energy.gap.noCoolingData');
  }

  const coolant = {
    used: hasCoolantData ? coolantUsedRaw : null,
    total: hasCoolantData ? coolantTotalRaw : null,
    percent: hasCoolantData && coolantTotalRaw > 0 ? Math.round((coolantUsedRaw / coolantTotalRaw) * 100) : null,
    ...(hasCoolantData && coolantTotalRaw <= 0 && coolantUsedRaw > 0 ? { stalled: true } : {}),
  };

  const current = emModelAssigned(
    entries.map((e) => {
      const item = emModelItem(e.draw);
      if (e.key === null) return { item, assigned: item.segments };
      const share = columnShare.get(e.key) ?? -1;
      return { item, assigned: share < 0 ? null : item.segments * share };
    }),
    armorSignal,
  );
  const emRaw = current.em;
  const irRaw = current.ir;
  const hasSignature = draws.some((d) => d.emNominal > 0 || d.irNominal > 0);
  const cs = (() => {
    const axes = crossSectionAxes(
      input.shipStats as Record<string, Record<string, unknown>> | null | undefined,
    );
    const vals = [axes.x, axes.y, axes.z].filter((v): v is number => v !== null);
    return vals.length > 0 ? round(Math.max(...vals) * (armorSignal?.crossSection ?? 1)) : null;
  })();

  const prevFact = (key: PowerFactKey): number | null =>
    input.previous?.facts.find((f) => f.key === key)?.value ?? null;

  const fact = (
    key: PowerFactKey,
    value: number | null,
    lowerIsBetter: boolean,
    gapKey: string,
  ): PowerFact => {
    const previous = prevFact(key);
    const delta = value != null && previous != null && value !== previous ? round(value - previous) : null;
    return {
      key,
      labelKey: FACT_KEYS[key].labelKey,
      tooltipKey: FACT_KEYS[key].tooltipKey,
      value,
      previous,
      delta,
      lowerIsBetter,
      gapKey: value == null ? gapKey : null,
    };
  };

  const facts: PowerFact[] = [
    // The model's heat signature is what the running coolers radiate. With all
    // of them off it has no figure, and a 0 would read as "invisible".
    fact(
      'ir',
      hasSignature && !coolant.stalled ? irRaw : null,
      true,
      coolant.stalled ? 'codex.energy.gap.coolersOff' : 'codex.energy.gap.noSignatureData',
    ),
    fact('em', hasSignature ? emRaw : null, true, 'codex.energy.gap.noSignatureData'),
    fact('crossSection', cs, true, 'codex.summary.gap.noSignature'),
    fact('coolant', coolant.percent, true, coolant.stalled ? 'codex.energy.gap.coolersOff' : 'codex.energy.gap.noCoolingData'),
  ];

  const ready =
    budgetTotal !== null &&
    !overBudget &&
    (coolant.used === null || coolant.total === null || coolant.used <= coolant.total);

  return {
    available: budgetTotal !== null,
    gapKeys,
    mode,
    preset,
    cutGroups,
    levels,
    budgetTotal,
    budgetUsed,
    budgetMinimum,
    overBudget,
    groups,
    facts,
    coolant,
    ready,
    readinessKey: ready ? 'codex.energy.readiness.ok' : 'codex.energy.readiness.no',
    weaponsCut: cutGroups.has('weapons'),
    armorSignal,
  };
}

/** Toggle one column's cut state (the icon button is a toggle — B-C2). */
export function togglePowerGroup(
  cutGroups: ReadonlySet<PowerColumnKey>,
  key: PowerColumnKey,
): ReadonlySet<PowerColumnKey> {
  const next = new Set(cutGroups);
  if (!next.delete(key)) next.add(key);
  return next;
}

/**
 * What ONE click on pip `level` (1-based, counted from the bottom) of a column
 * does to the draft (F1c, feedback 590230e3):
 *   * the TOPMOST pip while the column already sits at full capacity → the
 *     column switches OFF (a cut, exactly like the icon button);
 *   * any other pip → the column is switched on (if it was cut) and pinned at
 *     exactly `level` segments — lower pips lower it, higher pips raise it.
 * Pure: returns the next cut set + levels, never mutates the inputs.
 */
export function clickPowerPip(
  cutGroups: ReadonlySet<PowerColumnKey>,
  levels: PowerLevels,
  row: Pick<PowerGroupRow, 'key' | 'allocated' | 'capacity' | 'cut'>,
  level: number,
): { cutGroups: ReadonlySet<PowerColumnKey>; levels: PowerLevels } {
  const lvl = Math.max(0, Math.min(row.capacity, Math.floor(level)));
  const n = ALL_OR_NOTHING.has(row.key as PowerGroup) && lvl > 0 ? row.capacity : lvl;
  const nextCut = new Set(cutGroups);
  const nextLevels: Partial<Record<PowerColumnKey, number>> = { ...levels };
  if (!row.cut && n > 0 && n === row.capacity && row.allocated === row.capacity) {
    nextCut.add(row.key);
    delete nextLevels[row.key];
  } else {
    nextCut.delete(row.key);
    nextLevels[row.key] = n;
  }
  return { cutGroups: nextCut, levels: nextLevels };
}

/** `Zurücksetzen` — the default dock state (auto, nothing cut, no pins, SCM). */
export function resetPowerState(): {
  cutGroups: ReadonlySet<PowerColumnKey>;
  levels: PowerLevels;
  mode: FlightMode;
  preset: PowerPreset;
} {
  return { cutGroups: new Set<PowerColumnKey>(), levels: {}, mode: 'scm', preset: 'auto' };
}

/** The groups the stealth preset switches off (#352): everything that is not
 * the drive or the cooling — weapons, shields, quantum, tractor, radar, life
 * support. Each of them radiates EM while it holds power. */
export const STEALTH_CUT_GROUPS: readonly PowerGroup[] = ['weapons', 'shields', 'quantum', 'tractor', 'radar', 'life'];

/**
 * `Schleichen` — the lowest-EM state a pilot would actually fly (#352):
 *   1. every group in {@link STEALTH_CUT_GROUPS} is cut;
 *   2. the drive (`thrusters`) is pinned at its gold minimum (F2), or at ONE
 *      segment when the data gives it no minimum — zero would park the ship;
 *   3. every cooler unit starts at its gold minimum; while the cooling usage
 *      (F4) is above 100 %, the cooler units are raised one segment at a time
 *      in dock order until it fits or all run at capacity;
 *   4. then surplus cooler units are cut from the last one backwards as long
 *      as the usage stays ≤ 100 % — the first unit always stays on.
 * Without coolant data the coolers simply stay at their minimum. The result
 * goes through the normal deal (preset `stealth` = minimums + pins), so it
 * stays inside the reactor's supply like any pin (F1c).
 */
export function stealthPowerState(
  input: Pick<PowerSheetInput, 'occupants' | 'shipStats' | 'schemaVersion' | 'mode'>,
): { cutGroups: ReadonlySet<PowerColumnKey>; levels: PowerLevels } {
  const cut = new Set<PowerColumnKey>(STEALTH_CUT_GROUPS);
  const levels: Partial<Record<PowerColumnKey, number>> = {};
  const run = (): PowerSheet =>
    computePowerSheet({ ...input, preset: 'stealth', cutGroups: cut, levels });
  const base = run();
  const drive = base.groups.find((g) => g.key === 'thrusters');
  if (drive && drive.state !== 'absent' && drive.state !== 'noChannel' && drive.capacity > 0) {
    levels.thrusters = Math.min(drive.capacity, Math.max(drive.minimum, 1));
  }
  const coolerRows = base.groups.filter((g) => g.unit !== null && g.state !== 'absent');
  for (const g of coolerRows) levels[g.key] = g.minimum;
  const over = (sheet: PowerSheet): boolean => sheet.coolant.stalled === true || (sheet.coolant.percent !== null && sheet.coolant.percent > 100);
  let sheet = run();
  while (over(sheet)) {
    const next = coolerRows.find((g) => (levels[g.key] ?? 0) < g.capacity);
    if (!next) break;
    const before = sheet.groups.find((r) => r.key === next.key)?.allocated ?? 0;
    levels[next.key] = (levels[next.key] ?? 0) + 1;
    sheet = run();
    // the reactor had no free segment for the raise — stop, never loop
    if ((sheet.groups.find((r) => r.key === next.key)?.allocated ?? 0) <= before) {
      levels[next.key] = before;
      sheet = run();
      break;
    }
  }
  if (sheet.coolant.percent !== null) {
    for (let i = coolerRows.length - 1; i >= 1; i--) {
      const key = coolerRows[i].key;
      cut.add(key);
      if (over(run())) {
        cut.delete(key);
        break;
      }
      delete levels[key];
    }
  }
  return { cutGroups: cut, levels };
}

/** Cooling usage → the dock's "x % Luft" / "x % zu wenig" line (#352): the
 * in-game reading, where 100 % is exactly the installed cooling. */
export function coolingMargin(percent: number | null): { over: boolean; pct: number } | null {
  if (percent === null) return null;
  return percent > 100 ? { over: true, pct: percent - 100 } : { over: false, pct: 100 - percent };
}

/** Tolerant parse of a serialized column-key list — unknown keys are dropped. */
export function parsePowerGroups(raw: readonly string[] | null | undefined): Set<PowerColumnKey> {
  const out = new Set<PowerColumnKey>();
  for (const r of raw ?? []) {
    const k = r.trim();
    if (isPowerColumnKey(k)) out.add(k);
  }
  return out;
}

/** Tolerant parse of serialized pins — unknown keys and junk values are dropped. */
export function parsePowerLevels(raw: Readonly<Record<string, unknown>> | null | undefined): PowerLevels {
  const out: Partial<Record<PowerColumnKey, number>> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const key = k.trim();
    if (!isPowerColumnKey(key)) continue;
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    if (!Number.isFinite(n) || n < 0) continue;
    out[key] = Math.floor(n);
  }
  return out;
}

/**
 * Legacy draft → per-unit columns (F1d). Drafts saved before the coolers
 * split (localStorage or a shared `pw` link) carry ONE `coolers` entry for the
 * summed group. Mapped onto every installed unit on load:
 *   * a `coolers` CUT switches every unit off;
 *   * a `coolers` PIN of N segments becomes ⌈N / units⌉ on each unit — the
 *     pilot had pinned the group's TOTAL, so the split keeps that total (or
 *     rounds one segment up) instead of multiplying it by the unit count;
 *   * a unit that already carries its own key keeps it.
 * The legacy key itself is removed so that a later per-unit toggle cannot
 * fight a group-level cut still sitting in the set. With no cooler installed
 * nothing is mapped: the single empty `coolers` column has nothing to pin.
 */
export function migrateLegacyCoolerDraft(
  cutGroups: ReadonlySet<PowerColumnKey>,
  levels: PowerLevels,
  units: number,
): { cutGroups: ReadonlySet<PowerColumnKey>; levels: PowerLevels } {
  const legacyCut = cutGroups.has('coolers');
  const legacyPin = pinnedLevel(levels, 'coolers');
  if (units < 1 || (!legacyCut && legacyPin === null)) return { cutGroups, levels };
  const nextCut = new Set(cutGroups);
  const nextLevels: Partial<Record<PowerColumnKey, number>> = { ...levels };
  nextCut.delete('coolers');
  delete nextLevels['coolers'];
  for (let u = 1; u <= units; u++) {
    const key = coolerUnitKey(u);
    if (legacyCut) nextCut.add(key);
    if (legacyPin !== null && pinnedLevel(levels, key) === null) {
      nextLevels[key] = Math.ceil(legacyPin / units);
    }
  }
  return { cutGroups: nextCut, levels: nextLevels };
}

export function isFlightMode(v: unknown): v is FlightMode {
  return v === 'scm' || v === 'nav';
}

export function isDockPosition(v: unknown): v is DockPosition {
  return typeof v === 'string' && (DOCK_POSITIONS as readonly string[]).includes(v);
}

/** The occupants as EM-model items (#967): role from the power group, full
 * segments = whole segments + standard units / (4/3). Reserve shield generators
 * are off the grid here as in the dock (`withReserveShields`). */
export function emModelItems(occupants: readonly SummaryOccupant[]): EmModelItem[] {
  return withReserveShields(occupants)
    .filter((o) => !!o.payload)
    .map((o) => occupantDraw(o))
    .filter((d) => !d.missing)
    .map(emModelItem);
}

/** One draw as an EM-model item. A thruster draws no segment in the data
 * (its EM follows throttle), so a segment-free `thrusters` draw is `thruster`. */
export function emModelItem(d: OccupantDraw): EmModelItem {
  const segments = d.consumeSegments + d.consumeUnits / STANDARD_UNITS_PER_SEGMENT;
  const role: EmModelRole =
    d.generateSegments > 0
      ? 'powerPlant'
      : d.group === 'shields'
        ? 'shield'
        : d.group === 'quantum'
          ? 'quantum'
          : d.group === 'coolers'
            ? 'cooler'
            : d.group === 'thrusters' && segments === 0
              ? 'thruster'
              : 'consumer';
  return {
    role,
    segments,
    minFraction: d.minFraction,
    generateSegments: d.generateSegments,
    em: d.emNominal,
    ir: d.irNominal,
    count: d.count,
    coolantGenerate: d.coolantGenerate,
    coolantConsume: d.coolantConsume,
    coolantUser: d.group !== null && COOLANT_USERS.has(d.group) && d.generateSegments === 0,
    bands: d.bands,
  };
}

/** Groups whose items draw coolant for their own segments (cooling model, #1316). */
const COOLANT_USERS: ReadonlySet<PowerGroup> = new Set<PowerGroup>(['shields', 'radar', 'life', 'quantum', 'tractor']);

/**
 * The ranking sheet's signature values from the SAME model the strip shows
 * (IR and EM of the powered components at the default allocation, times the
 * hull armor's factor). The ship payload carries no signature stats of its own,
 * so the sheet ir and emLoad were always null and the hexagon marked them
 * as gaps while the strip printed km. A value stays null when the model has
 * none. emIdle / emMax / emQuantum come from the EM model (#967).
 */
export function withPowerSignature(
  sheet: KpiSheet,
  occupants: readonly SummaryOccupant[],
  shipStats: Record<string, Record<string, unknown>> | null | undefined,
  schemaVersion: number | null | undefined,
  /** The default deal of these occupants when the caller already has it. */
  power?: PowerSheet,
): KpiSheet {
  const facts = (power ?? computePowerSheet({ occupants, shipStats, schemaVersion })).facts;
  const ir = facts.find((f) => f.key === 'ir')?.value ?? null;
  const em = facts.find((f) => f.key === 'em')?.value ?? null;
  // #967 — idle / maximum / quantum from the EM model (codex-em-model.ts).
  const items = emModelItems(occupants);
  const hasEm = items.some((i) => i.em > 0);
  const armor = armorSignalMultipliers(findArmorPayload(occupants));
  const run = (scenario: 'idle' | 'max' | 'quantum'): number | null =>
    hasEm ? emModel(items, scenario, armor).em : null;
  return {
    ...sheet,
    ir: sheet.ir ?? ir,
    emLoad: sheet.emLoad ?? em,
    emIdle: sheet.emIdle ?? run('idle'),
    emMax: sheet.emMax ?? run('max'),
    emQuantum: sheet.emQuantum ?? run('quantum'),
  };
}
