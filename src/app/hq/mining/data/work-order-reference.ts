import type { DataSource } from '../../../shared/data-age/data-age';
import type { CrewRole, WorkOrder, WorkOrderKind } from './work-order.types';

/**
 * The maintained reference list behind crew work orders and the refinery reference page: materials,
 * the nine refining methods, the refineries with their yield bonuses and the split weights.
 *
 * NOTHING in this file is read from the game files. Names are the names the game shows; every number is
 * hand-maintained and carries the state of its group in {@link REFERENCE_GROUPS}: an "as of" date, where
 * the values come from and how far they can be trusted. A page that shows a number from here shows that
 * date and its source once (`<sc-mining-ref-note>`). Live sale prices come from `WorkOrderPricesService`;
 * `price` below is only the fallback when no live price is known.
 * Sources and the mapping: docs/concepts/research/refining-reference.md (Star Citizen Alpha 4.10.3).
 * Game data replaces this list once the Data Uploader projects materials and refining methods.
 */

/** Date the list was last maintained (ISO day). Bump it with every edit of a value below. */
export const REFERENCE_AS_OF = '2026-12-01';

/**
 * How far a group's values can be trusted.
 * - `names`: in-game names (wiki game-data infoboxes and the commodity list of the price proxy, 4.10.3).
 * - `sourced`: dated crowd data (UEX Corp community reports, Star Citizen Wiki), checked against a second source
 *   where the research names one. Good for planning; the game can differ, the terminal decides.
 * - `formula`: a community formula; for the yield it matches three real refinery reports.
 * - `unverified`: no reliable source; only a rough estimate the user overwrites (never shown as a number on its own).
 * - `decision`: a product decision of this app, not game data.
 */
export type ReferenceTrust = 'names' | 'sourced' | 'formula' | 'unverified' | 'decision';

export interface ReferenceGroupInfo {
  readonly asOf: string;
  /** The patch the values were checked in, and who says so; null = no game data (a decision of this app). */
  readonly stand: { readonly patch: string; readonly source: DataSource } | null;
  readonly trust: ReferenceTrust;
  /** i18n key of the one-line source note (`miningData.source.*` in public/i18n). */
  readonly sourceKey: string;
}

export type ReferenceGroupId =
  | 'materialNames'
  | 'materialPrices'
  | 'methodNames'
  | 'methodTiers'
  | 'yieldFormula'
  | 'methodFees'
  | 'methodTimes'
  | 'stationBonuses'
  | 'roleWeights';

export const REFERENCE_GROUPS: Readonly<Record<ReferenceGroupId, ReferenceGroupInfo>> = {
  materialNames: { asOf: '2026-11-30', stand: { patch: '4.10.3', source: 'sc-wiki' }, trust: 'names', sourceKey: 'miningData.source.materialNames' },
  // UEX average sell price per SCU, snapshot of this day; the live price wins.
  materialPrices: { asOf: '2026-11-30', stand: { patch: '4.10.3', source: 'uex' }, trust: 'sourced', sourceKey: 'miningData.source.materialPrices' },
  methodNames: { asOf: '2026-11-30', stand: { patch: '4.10.3', source: 'sc-wiki' }, trust: 'names', sourceKey: 'miningData.source.methodNames' },
  // Star Citizen Wiki "Refining" (28 Nov 2026) and the UEX method records, fetched 2026-11-30.
  methodTiers: { asOf: '2026-11-30', stand: { patch: '4.10.3', source: 'community' }, trust: 'sourced', sourceKey: 'miningData.source.methodTiers' },
  yieldFormula: { asOf: '2026-11-30', stand: { patch: '4.10.3', source: 'community' }, trust: 'formula', sourceKey: 'miningData.source.yieldFormula' },
  // No source gives absolute fees or run times that match real reports: pages show the tier only.
  methodFees: { asOf: '2026-11-30', stand: { patch: '4.10.3', source: 'community' }, trust: 'unverified', sourceKey: 'miningData.source.methodFees' },
  methodTimes: { asOf: '2026-11-30', stand: { patch: '4.10.3', source: 'community' }, trust: 'unverified', sourceKey: 'miningData.source.methodTimes' },
  // UEX refinery yields, monthly values modified 2026-10-16 to 2026-11-19: the date is the newest one.
  stationBonuses: { asOf: '2026-11-19', stand: { patch: '4.10.3', source: 'uex' }, trust: 'sourced', sourceKey: 'miningData.source.stationBonuses' },
  roleWeights: { asOf: '2026-11-29', stand: null, trust: 'decision', sourceKey: 'miningData.source.roleWeights' },
};

export type MaterialGroup = 'ore' | 'gem' | 'salvage';

export interface MiningMaterial {
  readonly id: string;
  /** In-game name (a game string, not UI copy). Group `materialNames`. */
  readonly name: string;
  readonly group: MaterialGroup;
  /** Kinds the material can come from. */
  readonly kinds: readonly WorkOrderKind[];
  /** Fallback sell price in aUEC per SCU (refined ore, raw gem, salvage). Group `materialPrices`. */
  readonly price: number;
  /** The fallback price is the midpoint of a published range (the source has no average for it). */
  readonly priceMidpoint?: true;
  /**
   * Raw structural salvage only: the id of the material a refinery turns it into. It has no sale price of its own
   * (`price` is the product's), so it is worth something only in an order with a refinery step.
   */
  readonly refinesInto?: string;
  /** Handling note, i18n key or null. */
  readonly noteKey: string | null;
}

const SHIP: readonly WorkOrderKind[] = ['ship'];
const FPS: readonly WorkOrderKind[] = ['fps'];
const ROC: readonly WorkOrderKind[] = ['roc'];

/**
 * Ship ores (sold refined), gems (sold raw) and salvage, by group and falling fallback price.
 * Left out on purpose: Diamond and Cobalt (not mineable in 4.10.3); Saldynium, Jaclium, Sadaryx and Carinite (mining
 * kind unknown).
 * The three raw structural-salvage inputs (Construction Material Salvage / Rubble / Pebbles, since 4.3.2) are refined
 * into Construction Materials: owner decision 2026-12-01 (oq-salvage-refining), a salvage order may carry a refinery
 * step. Names: group `materialNames` (trust `names`, research § 4). They have no sale price of their own, so their
 * fallback price is the product's (group `materialPrices`, `sourced`). Which ship size yields which type: not found.
 */
export const MATERIALS: readonly MiningMaterial[] = [
  // The id keeps the common spelling; the game (and the price list) writes "Quantainium".
  { id: 'quantanium', name: 'Quantainium', group: 'ore', kinds: SHIP, price: 148416, noteKey: 'mining.material.note.quantanium' },
  { id: 'stileron', name: 'Stileron', group: 'ore', kinds: SHIP, price: 137054, noteKey: null },
  { id: 'savrilium', name: 'Savrilium', group: 'ore', kinds: SHIP, price: 119487, noteKey: null },
  { id: 'riccite', name: 'Riccite', group: 'ore', kinds: SHIP, price: 67992, noteKey: null },
  { id: 'lindinium', name: 'Lindinium', group: 'ore', kinds: SHIP, price: 47266, noteKey: null },
  { id: 'ouratite', name: 'Ouratite', group: 'ore', kinds: SHIP, price: 44000, priceMidpoint: true, noteKey: null },
  { id: 'gold', name: 'Gold', group: 'ore', kinds: SHIP, price: 28661, noteKey: null },
  { id: 'bexalite', name: 'Bexalite', group: 'ore', kinds: SHIP, price: 28622, noteKey: null },
  { id: 'borase', name: 'Borase', group: 'ore', kinds: SHIP, price: 27255, noteKey: null },
  { id: 'taranite', name: 'Taranite', group: 'ore', kinds: SHIP, price: 26403, noteKey: null },
  { id: 'beryl', name: 'Beryl', group: 'ore', kinds: SHIP, price: 19658, noteKey: null },
  { id: 'tungsten', name: 'Tungsten', group: 'ore', kinds: SHIP, price: 10365, noteKey: null },
  { id: 'agricium', name: 'Agricium', group: 'ore', kinds: SHIP, price: 9697, noteKey: null },
  { id: 'laranite', name: 'Laranite', group: 'ore', kinds: SHIP, price: 8510, noteKey: null },
  { id: 'titanium', name: 'Titanium', group: 'ore', kinds: SHIP, price: 8115, noteKey: null },
  { id: 'torite', name: 'Torite', group: 'ore', kinds: SHIP, price: 7668, noteKey: null },
  { id: 'aslarite', name: 'Aslarite', group: 'ore', kinds: SHIP, price: 5100, noteKey: null },
  { id: 'ice', name: 'Pressurized Ice', group: 'ore', kinds: SHIP, price: 4950, priceMidpoint: true, noteKey: null },
  { id: 'hephaestanite', name: 'Hephaestanite', group: 'ore', kinds: SHIP, price: 4640, noteKey: null },
  { id: 'quartz', name: 'Quartz', group: 'ore', kinds: SHIP, price: 4317, noteKey: null },
  { id: 'tin', name: 'Tin', group: 'ore', kinds: SHIP, price: 4043, noteKey: null },
  { id: 'copper', name: 'Copper', group: 'ore', kinds: SHIP, price: 3730, noteKey: null },
  { id: 'aluminum', name: 'Aluminum', group: 'ore', kinds: SHIP, price: 3671, noteKey: null },
  { id: 'corundum', name: 'Corundum', group: 'ore', kinds: SHIP, price: 3638, noteKey: null },
  { id: 'iron', name: 'Iron', group: 'ore', kinds: SHIP, price: 3391, noteKey: null },
  { id: 'silicon', name: 'Silicon', group: 'ore', kinds: SHIP, price: 2404, noteKey: null },
  { id: 'inert', name: 'Inert Materials', group: 'ore', kinds: SHIP, price: 4, noteKey: 'mining.material.note.inert' },
  { id: 'janalite', name: 'Janalite', group: 'gem', kinds: FPS, price: 1504270, noteKey: null },
  // Some Hadanite deposits need a size-0 laser: on foot and by ROC.
  { id: 'hadanite', name: 'Hadanite', group: 'gem', kinds: ['roc', 'fps'], price: 533823, noteKey: null },
  { id: 'feynmaline', name: 'Feynmaline', group: 'gem', kinds: ROC, price: 333284, noteKey: null },
  { id: 'dolivine', name: 'Dolivine', group: 'gem', kinds: FPS, price: 144573, noteKey: null },
  { id: 'beradom', name: 'Beradom', group: 'gem', kinds: ROC, price: 141624, noteKey: null },
  { id: 'aphorite', name: 'Aphorite', group: 'gem', kinds: FPS, price: 98749, noteKey: null },
  { id: 'glacosite', name: 'Glacosite', group: 'gem', kinds: ROC, price: 96320, noteKey: null },
  { id: 'cmat', name: 'Construction Materials', group: 'salvage', kinds: ['salvage'], price: 11814, noteKey: null },
  { id: 'rmc', name: 'Recycled Material Composite', group: 'salvage', kinds: ['salvage'], price: 6869, noteKey: null },
  { id: 'cm-salvage', name: 'Construction Material Salvage', group: 'salvage', kinds: ['salvage'], price: 11814, refinesInto: 'cmat', noteKey: 'mining.material.note.cmRaw' },
  { id: 'cm-rubble', name: 'Construction Material Rubble', group: 'salvage', kinds: ['salvage'], price: 11814, refinesInto: 'cmat', noteKey: 'mining.material.note.cmRaw' },
  { id: 'cm-pebbles', name: 'Construction Material Pebbles', group: 'salvage', kinds: ['salvage'], price: 11814, refinesInto: 'cmat', noteKey: 'mining.material.note.cmRaw' },
];

/** 1 = best of the three tiers. */
export type MethodTier = 1 | 2 | 3;

export interface RefiningMethod {
  readonly id: string;
  /** In-game name. Group `methodNames`. */
  readonly name: string;
  /** Group `methodTiers`: which of three steps the method sits on for yield, cost and speed. */
  readonly yieldTier: MethodTier;
  readonly costTier: MethodTier;
  readonly speedTier: MethodTier;
  /** The sources disagree on the cost tier (the older UEX record says 2); pages mark it. */
  readonly costContested?: true;
}

/** The nine refining methods the game offers (the in-game tooltips are wrong, per the wiki). */
export const REFINING_METHODS: readonly RefiningMethod[] = [
  { id: 'dinyx', name: 'Dinyx Solventation', yieldTier: 1, costTier: 1, speedTier: 3 },
  { id: 'ferron', name: 'Ferron Exchange', yieldTier: 1, costTier: 2, speedTier: 3 },
  { id: 'pyrometric', name: 'Pyrometric Chromalysis', yieldTier: 1, costTier: 3, speedTier: 3 },
  { id: 'thermonatic', name: 'Thermonatic Deposition', yieldTier: 2, costTier: 1, speedTier: 3, costContested: true },
  { id: 'electrostarolysis', name: 'Electrostarolysis', yieldTier: 2, costTier: 2, speedTier: 2 },
  { id: 'gaskin', name: 'Gaskin Process', yieldTier: 2, costTier: 3, speedTier: 1 },
  { id: 'kazen', name: 'Kazen Winnowing', yieldTier: 3, costTier: 1, speedTier: 2, costContested: true },
  { id: 'cormack', name: 'Cormack Method', yieldTier: 3, costTier: 2, speedTier: 1 },
  { id: 'xcr', name: 'XCR Reaction', yieldTier: 3, costTier: 3, speedTier: 1 },
];

/**
 * Group `yieldFormula`: refined = round(raw x BASE_RECOVERY x (1 + station bonus) x YIELD_FACTOR[tier]).
 * Rounded, not floored: three real refinery reports match the rounded value and miss the floored one.
 */
export const BASE_RECOVERY = 0.85;
export const YIELD_FACTOR: Readonly<Record<MethodTier, number>> = { 1: 1, 2: 0.85, 3: 0.7 };
/**
 * Group `methodFees` (unverified): rough fee per raw SCU by cost tier. It only prefills the order form, labelled as a
 * rough guide the terminal overrides; no page presents it as a reference value.
 */
export const FEE_PER_SCU: Readonly<Record<MethodTier, number>> = { 1: 60, 2: 110, 3: 180 };
/** Group `methodTimes` (unverified): rough run time in minutes per raw SCU by speed tier, same use as the fee. */
export const MINUTES_PER_SCU: Readonly<Record<MethodTier, number>> = { 1: 1, 2: 1.8, 3: 3 };

export type RefinerySystem = 'stanton' | 'pyro' | 'nyx';

export interface Refinery {
  readonly id: string;
  readonly name: string;
  readonly system: RefinerySystem;
  /** Group `stationBonuses`: yield bonus per ore id as a fraction (+0.06 = +6 %). Missing ore = 0. */
  readonly bonus: Readonly<Record<string, number>>;
}

// Stations that share one bonus table in the source.
const BONUS_PYRO_LIKE = { tungsten: 0.04, quantanium: 0.02, laranite: 0.02, borase: 0.01, bexalite: -0.02, gold: -0.03, aluminum: -0.04, copper: -0.05, corundum: -0.05, iron: -0.05, agricium: -0.08 };
const BONUS_ARC_L1 = { quartz: 0.11, beryl: 0.07, titanium: 0.05, quantanium: 0.03, iron: 0.01, laranite: -0.02, corundum: -0.04, hephaestanite: -0.04, aluminum: -0.05, taranite: -0.06 };
const BONUS_CRU_L1 = { beryl: 0.07, corundum: 0.07, iron: 0.02, tungsten: 0.02, titanium: -0.01, hephaestanite: -0.02, bexalite: -0.06, gold: -0.06, laranite: -0.08 };
const BONUS_MIC_L1 = { agricium: 0.08, aluminum: 0.07, copper: 0.04, corundum: 0.02, laranite: 0.02, gold: 0.01, quartz: -0.03, beryl: -0.06 };

/**
 * The 20 refineries with current reports, by system. A gateway station is named after the system it leads to, so the
 * system it sits in is added to its name. Pyro and Nyx bonuses rest on one source (that includes Levski's bonuses for
 * the raw structural-salvage inputs: Rubble +9, Salvage +8, none for Pebbles); Stileron and Riccite have no bonus anywhere.
 */
export const REFINERIES: readonly Refinery[] = [
  { id: 'arc-l1', name: 'ARC-L1 Wide Forest Station', system: 'stanton', bonus: BONUS_ARC_L1 },
  { id: 'arc-l2', name: 'ARC-L2 Lively Pathway Station', system: 'stanton', bonus: { gold: 0.07, copper: 0.06, quantanium: 0.03, titanium: 0.03, bexalite: 0.02, borase: 0.02, corundum: -0.03, tungsten: -0.06, hephaestanite: -0.08 } },
  { id: 'arc-l4', name: 'ARC-L4 Faint Glen Station', system: 'stanton', bonus: { taranite: 0.05, titanium: -0.02, quartz: -0.02, aluminum: -0.03, agricium: -0.04, beryl: -0.04, copper: -0.04, gold: -0.04, hephaestanite: -0.05, tungsten: -0.05, corundum: -0.09 } },
  { id: 'cru-l1', name: 'CRU-L1 Ambitious Dream Station', system: 'stanton', bonus: BONUS_CRU_L1 },
  { id: 'hur-l1', name: 'HUR-L1 Green Glade Station', system: 'stanton', bonus: BONUS_PYRO_LIKE },
  { id: 'hur-l2', name: 'HUR-L2 Faithful Dream Station', system: 'stanton', bonus: { quantanium: 0.02, beryl: 0.01, corundum: 0.01, gold: 0.01, laranite: -0.01, agricium: -0.02, copper: -0.03, taranite: -0.03 } },
  { id: 'mic-l1', name: 'MIC-L1 Shallow Frontier Station', system: 'stanton', bonus: BONUS_MIC_L1 },
  { id: 'mic-l2', name: 'MIC-L2 Long Forest Station', system: 'stanton', bonus: { bexalite: 0.09, gold: 0.09, tungsten: 0.09, corundum: 0.06, titanium: 0.06, copper: 0.02, quantanium: 0.01, laranite: -0.01, borase: -0.03, quartz: -0.05, beryl: -0.08 } },
  { id: 'mic-l5', name: 'MIC-L5 Modern Icarus Station', system: 'stanton', bonus: { titanium: 0.13, bexalite: 0.12, borase: 0.09, copper: 0.09, hephaestanite: 0.08, iron: 0.08, torite: 0.08, beryl: 0.07, lindinium: 0.07, savrilium: 0.06 } },
  { id: 'stanton-pyro-gateway', name: 'Pyro Gateway (Stanton)', system: 'stanton', bonus: BONUS_CRU_L1 },
  { id: 'stanton-nyx-gateway', name: 'Nyx Gateway (Stanton)', system: 'stanton', bonus: BONUS_ARC_L1 },
  { id: 'stanton-terra-gateway', name: 'Terra Gateway (Stanton)', system: 'stanton', bonus: BONUS_MIC_L1 },
  { id: 'pyro-checkmate', name: 'Checkmate Station', system: 'pyro', bonus: BONUS_PYRO_LIKE },
  { id: 'pyro-orbituary', name: 'Orbituary', system: 'pyro', bonus: BONUS_PYRO_LIKE },
  { id: 'pyro-ruin', name: 'Ruin Station', system: 'pyro', bonus: BONUS_PYRO_LIKE },
  { id: 'pyro-stanton-gateway', name: 'Stanton Gateway (Pyro)', system: 'pyro', bonus: BONUS_PYRO_LIKE },
  { id: 'pyro-nyx-gateway', name: 'Nyx Gateway (Pyro)', system: 'pyro', bonus: BONUS_PYRO_LIKE },
  {
    id: 'nyx-levski',
    name: 'Levski',
    system: 'nyx',
    bonus: {
      ice: 0.1, tin: 0.09, agricium: 0.08, aluminum: 0.08, beryl: 0.08, bexalite: 0.08, borase: 0.08, copper: 0.08, corundum: 0.08,
      hephaestanite: 0.08, iron: 0.08, quartz: 0.08, silicon: 0.08, taranite: 0.08, titanium: 0.08, tungsten: 0.08,
      laranite: 0.07, gold: 0.05, quantanium: 0.05, lindinium: 0.04, savrilium: 0.01, torite: 0.01,
      'cm-rubble': 0.09, 'cm-salvage': 0.08,
    },
  },
  { id: 'nyx-pyro-gateway', name: 'Pyro Gateway (Nyx)', system: 'nyx', bonus: BONUS_PYRO_LIKE },
  { id: 'nyx-stanton-gateway', name: 'Stanton Gateway (Nyx)', system: 'nyx', bonus: BONUS_PYRO_LIKE },
];

/** The systems of {@link REFINERIES} in the order the reference shows them. */
export const REFINERY_SYSTEMS: readonly RefinerySystem[] = ['stanton', 'pyro', 'nyx'];

/**
 * Group `roleWeights`: the fixed weights of the split mode "by role", the same for everyone
 * (pilot 1.25, miner / salvager / turret 1, scout / hauler 0.75, refiner 0.5). Not editable in this build.
 */
export const ROLE_WEIGHTS: Readonly<Record<CrewRole, number>> = {
  pilot: 1.25,
  miner: 1,
  salvager: 1,
  turret: 1,
  scout: 0.75,
  hauler: 0.75,
  refiner: 0.5,
};

export const CREW_ROLES = Object.keys(ROLE_WEIGHTS) as CrewRole[];

export function materialById(id: string): MiningMaterial | undefined {
  return MATERIALS.find((m) => m.id === id);
}
export function materialsOf(kind: WorkOrderKind): readonly MiningMaterial[] {
  return MATERIALS.filter((m) => m.kinds.includes(kind));
}
export function methodById(id: string | null): RefiningMethod | undefined {
  return id ? REFINING_METHODS.find((m) => m.id === id) : undefined;
}
export function refineryById(id: string | null): Refinery | undefined {
  return id ? REFINERIES.find((r) => r.id === id) : undefined;
}

/** The station with the highest positive yield bonus for an ore, or null when none gives one. */
export function bestRefineryFor(materialId: string): { readonly refinery: Refinery; readonly bonus: number } | null {
  let best: { refinery: Refinery; bonus: number } | null = null;
  for (const r of REFINERIES) {
    const b = r.bonus[materialId] ?? 0;
    if (b > 0 && (!best || b > best.bonus)) best = { refinery: r, bonus: b };
  }
  return best;
}

/** Gems (ROC / on foot) are entered in cSCU; everything else in SCU. */
export function unitOf(kind: WorkOrderKind): 'scu' | 'cscu' {
  return kind === 'roc' || kind === 'fps' ? 'cscu' : 'scu';
}
/** Kinds whose haul CAN go through a refinery: ship ore always does, structural salvage may. */
export function canRefine(kind: WorkOrderKind): boolean {
  return kind === 'ship' || kind === 'salvage';
}
/**
 * Whether this order has a refinery step: a ship mining order always, a salvage order when a refining method is
 * chosen (`methodId`), no other kind. The step decides the status flow, the timer, the fee and the yield.
 */
export function usesRefinery(order: Pick<WorkOrder, 'kind' | 'methodId'>): boolean {
  return order.kind === 'ship' || (order.kind === 'salvage' && order.methodId !== null);
}
/** A material a refinery takes: every ship ore, and the raw structural-salvage inputs. */
export function isRefinable(m: MiningMaterial): boolean {
  return m.group === 'ore' || !!m.refinesInto;
}
/** The material whose price a line sells at: the refined product for raw structural salvage, else itself. */
export function salePriceId(materialId: string): string {
  return materialById(materialId)?.refinesInto ?? materialId;
}
