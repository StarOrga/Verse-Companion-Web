import type { CrewRole, WorkOrderKind } from './work-order.types';

/**
 * The maintained reference list behind crew work orders and the refinery reference page: materials,
 * the nine refining methods, station bonuses and the split weights.
 *
 * NOTHING in this file is read from the game files. Names are the names the game shows; every number is
 * hand-maintained and carries the state of its group in {@link REFERENCE_GROUPS}: an "as of" date, where
 * the values come from and how far they can be trusted. A page that shows a number from here shows that
 * date (and, for `unverified` groups, says that the value is a placeholder). Live sale prices come from
 * `WorkOrderPricesService`; `price` below is only the fallback when no live price is known.
 * Game data replaces this list once the Data Uploader projects materials and refining methods.
 */

/** Date the list was last maintained (ISO day). Bump it with every edit of a value below. */
export const REFERENCE_AS_OF = '2026-11-29';

/**
 * How far a group's values can be trusted.
 * - `names`: in-game names. The material names were compared with the commodity list of the price proxy on
 *   the group's date (21 of 22 matched as written; "Quantainium" was corrected to the game's spelling);
 *   method and station names are taken over from the concept research and were not compared with a source.
 * - `formula`: a community formula, not confirmed by game data.
 * - `unverified`: placeholder values nobody sourced; fit for an estimate the user overwrites, nothing more.
 * - `decision`: a product decision of this app, not game data.
 */
export type ReferenceTrust = 'names' | 'formula' | 'unverified' | 'decision';

export interface ReferenceGroupInfo {
  readonly asOf: string;
  readonly trust: ReferenceTrust;
  /** i18n key of the one-line source note (`miningData.source.*` in public/i18n). */
  readonly sourceKey: string;
}

export type ReferenceGroupId = 'materialNames' | 'materialPrices' | 'materialRarity' | 'methodNames' | 'methodTiers' | 'yieldFormula' | 'methodFees' | 'methodTimes' | 'stationBonuses' | 'roleWeights';

export const REFERENCE_GROUPS: Readonly<Record<ReferenceGroupId, ReferenceGroupInfo>> = {
  materialNames: { asOf: '2026-11-30', trust: 'names', sourceKey: 'miningData.source.materialNames' },
  materialPrices: { asOf: REFERENCE_AS_OF, trust: 'unverified', sourceKey: 'miningData.source.materialPrices' },
  materialRarity: { asOf: REFERENCE_AS_OF, trust: 'unverified', sourceKey: 'miningData.source.materialRarity' },
  methodNames: { asOf: REFERENCE_AS_OF, trust: 'names', sourceKey: 'miningData.source.methodNames' },
  methodTiers: { asOf: REFERENCE_AS_OF, trust: 'unverified', sourceKey: 'miningData.source.methodTiers' },
  yieldFormula: { asOf: REFERENCE_AS_OF, trust: 'formula', sourceKey: 'miningData.source.yieldFormula' },
  methodFees: { asOf: REFERENCE_AS_OF, trust: 'unverified', sourceKey: 'miningData.source.methodFees' },
  methodTimes: { asOf: REFERENCE_AS_OF, trust: 'unverified', sourceKey: 'miningData.source.methodTimes' },
  stationBonuses: { asOf: REFERENCE_AS_OF, trust: 'unverified', sourceKey: 'miningData.source.stationBonuses' },
  roleWeights: { asOf: REFERENCE_AS_OF, trust: 'decision', sourceKey: 'miningData.source.roleWeights' },
};

export type MaterialGroup = 'ore' | 'gem' | 'salvage';

export interface MiningMaterial {
  readonly id: string;
  /** In-game name (a game string, not UI copy). Group `materialNames`. */
  readonly name: string;
  readonly group: MaterialGroup;
  /** Kinds the material can come from. */
  readonly kinds: readonly WorkOrderKind[];
  /** Fallback sell price in aUEC per SCU (refined ore, raw gem, salvage). Group `materialPrices`: unverified. */
  readonly price: number;
  /** 1 (common) to 5 (rare). Group `materialRarity`: unverified. */
  readonly rarity: 1 | 2 | 3 | 4 | 5;
  /** Handling note, i18n key or null. */
  readonly noteKey: string | null;
}

const SHIP: readonly WorkOrderKind[] = ['ship'];
const HAND: readonly WorkOrderKind[] = ['roc', 'fps'];

export const MATERIALS: readonly MiningMaterial[] = [
  // The id keeps the common spelling; the game (and the price list) writes "Quantainium".
  { id: 'quantanium', name: 'Quantainium', group: 'ore', kinds: SHIP, price: 21000, rarity: 5, noteKey: 'mining.material.note.quantanium' },
  { id: 'stileron', name: 'Stileron', group: 'ore', kinds: SHIP, price: 18200, rarity: 5, noteKey: null },
  { id: 'riccite', name: 'Riccite', group: 'ore', kinds: SHIP, price: 15400, rarity: 5, noteKey: null },
  { id: 'taranite', name: 'Taranite', group: 'ore', kinds: SHIP, price: 9100, rarity: 4, noteKey: null },
  { id: 'bexalite', name: 'Bexalite', group: 'ore', kinds: SHIP, price: 8200, rarity: 4, noteKey: null },
  { id: 'gold', name: 'Gold', group: 'ore', kinds: SHIP, price: 6100, rarity: 3, noteKey: null },
  { id: 'beryl', name: 'Beryl', group: 'ore', kinds: SHIP, price: 4200, rarity: 3, noteKey: null },
  { id: 'borase', name: 'Borase', group: 'ore', kinds: SHIP, price: 3300, rarity: 3, noteKey: null },
  { id: 'laranite', name: 'Laranite', group: 'ore', kinds: SHIP, price: 3000, rarity: 3, noteKey: null },
  { id: 'hephaestanite', name: 'Hephaestanite', group: 'ore', kinds: SHIP, price: 2900, rarity: 2, noteKey: null },
  { id: 'agricium', name: 'Agricium', group: 'ore', kinds: SHIP, price: 2700, rarity: 2, noteKey: null },
  { id: 'titanium', name: 'Titanium', group: 'ore', kinds: SHIP, price: 900, rarity: 1, noteKey: null },
  { id: 'copper', name: 'Copper', group: 'ore', kinds: SHIP, price: 600, rarity: 1, noteKey: null },
  { id: 'tungsten', name: 'Tungsten', group: 'ore', kinds: SHIP, price: 400, rarity: 1, noteKey: null },
  { id: 'iron', name: 'Iron', group: 'ore', kinds: SHIP, price: 350, rarity: 1, noteKey: null },
  { id: 'inert', name: 'Inert Materials', group: 'ore', kinds: SHIP, price: 20, rarity: 1, noteKey: 'mining.material.note.inert' },
  { id: 'hadanite', name: 'Hadanite', group: 'gem', kinds: HAND, price: 27500, rarity: 4, noteKey: null },
  { id: 'janalite', name: 'Janalite', group: 'gem', kinds: HAND, price: 18000, rarity: 4, noteKey: null },
  { id: 'aphorite', name: 'Aphorite', group: 'gem', kinds: HAND, price: 15000, rarity: 3, noteKey: null },
  { id: 'dolivine', name: 'Dolivine', group: 'gem', kinds: HAND, price: 13000, rarity: 3, noteKey: null },
  { id: 'rmc', name: 'Recycled Material Composite', group: 'salvage', kinds: ['salvage'], price: 9000, rarity: 2, noteKey: null },
  { id: 'cmat', name: 'Construction Materials', group: 'salvage', kinds: ['salvage'], price: 2500, rarity: 1, noteKey: null },
];

/** 1 = best of the three tiers. */
export type MethodTier = 1 | 2 | 3;

export interface RefiningMethod {
  readonly id: string;
  /** In-game name. Group `methodNames`. */
  readonly name: string;
  /** Group `methodTiers` (unverified): which of three steps the method sits on for yield, cost and speed. */
  readonly yieldTier: MethodTier;
  readonly costTier: MethodTier;
  readonly speedTier: MethodTier;
}

/** The nine refining methods the game offers. */
export const REFINING_METHODS: readonly RefiningMethod[] = [
  { id: 'dinyx', name: 'Dinyx Solventation', yieldTier: 1, costTier: 1, speedTier: 3 },
  { id: 'ferron', name: 'Ferron Exchange', yieldTier: 1, costTier: 2, speedTier: 3 },
  { id: 'pyrometric', name: 'Pyrometric Chromalysis', yieldTier: 1, costTier: 3, speedTier: 2 },
  { id: 'thermonatic', name: 'Thermonatic Deposition', yieldTier: 2, costTier: 1, speedTier: 2 },
  { id: 'electrostarolysis', name: 'Electrostarolysis', yieldTier: 2, costTier: 2, speedTier: 2 },
  { id: 'gaskin', name: 'Gaskin Process', yieldTier: 2, costTier: 3, speedTier: 1 },
  { id: 'kazen', name: 'Kazen Winnowing', yieldTier: 3, costTier: 1, speedTier: 1 },
  { id: 'cormack', name: 'Cormack Method', yieldTier: 3, costTier: 2, speedTier: 1 },
  { id: 'xcr', name: 'XCR Reaction', yieldTier: 3, costTier: 3, speedTier: 1 },
];

/** Group `yieldFormula`: refined = floor(raw x BASE_RECOVERY x (1 + station bonus) x YIELD_FACTOR[tier]). */
export const BASE_RECOVERY = 0.85;
export const YIELD_FACTOR: Readonly<Record<MethodTier, number>> = { 1: 1, 2: 0.85, 3: 0.7 };
/** Group `methodFees` (unverified): fee estimate in aUEC per raw SCU by cost tier. */
export const FEE_PER_SCU: Readonly<Record<MethodTier, number>> = { 1: 60, 2: 110, 3: 180 };
/** Group `methodTimes` (unverified): run-time estimate in minutes per raw SCU by speed tier. */
export const MINUTES_PER_SCU: Readonly<Record<MethodTier, number>> = { 1: 1, 2: 1.8, 3: 3 };

export interface Refinery {
  readonly id: string;
  readonly name: string;
  readonly system: 'stanton' | 'pyro';
  /** Group `stationBonuses` (unverified): yield bonus per ore id as a fraction (+0.06 = +6 %). Missing ore = 0. */
  readonly bonus: Readonly<Record<string, number>>;
}

export const REFINERIES: readonly Refinery[] = [
  { id: 'arc-l1', name: 'ARC-L1 Wide Forest Station', system: 'stanton', bonus: { quantanium: 0.03, gold: 0.05, taranite: -0.02, copper: 0.04 } },
  { id: 'cru-l1', name: 'CRU-L1 Ambitious Dream Station', system: 'stanton', bonus: { laranite: 0.06, agricium: 0.04, quantanium: -0.03 } },
  { id: 'hur-l1', name: 'HUR-L1 Green Glade Station', system: 'stanton', bonus: { bexalite: 0.05, borase: 0.03, iron: -0.02 } },
  { id: 'hur-l2', name: 'HUR-L2 Faithful Dream Station', system: 'stanton', bonus: { quantanium: 0.06, hephaestanite: 0.04, beryl: -0.03 } },
  { id: 'mic-l1', name: 'MIC-L1 Shallow Frontier Station', system: 'stanton', bonus: { taranite: 0.05, titanium: 0.06, gold: -0.02 } },
  { id: 'mic-l2', name: 'MIC-L2 Long Forest Station', system: 'stanton', bonus: { beryl: 0.05, tungsten: 0.04, laranite: -0.04 } },
  { id: 'pyro-checkmate', name: 'Checkmate Station', system: 'pyro', bonus: { stileron: 0.07, riccite: 0.04, quantanium: -0.05 } },
  { id: 'pyro-orbituary', name: 'Orbituary', system: 'pyro', bonus: { riccite: 0.06, iron: 0.05, stileron: -0.02 } },
];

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

/** Gems (ROC / on foot) are entered in cSCU; everything else in SCU. */
export function unitOf(kind: WorkOrderKind): 'scu' | 'cscu' {
  return kind === 'roc' || kind === 'fps' ? 'cscu' : 'scu';
}
export function usesRefinery(kind: WorkOrderKind): boolean {
  return kind === 'ship';
}
