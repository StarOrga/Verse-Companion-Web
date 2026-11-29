import { CrewRole, WorkOrderKind } from './mining-proto.types';

/**
 * PROTOTYPE reference data (concept/mining-crew-ops). Every number here is a
 * SAMPLE value, shown in the UI behind a visible "sample data" tag. Names are
 * the in-game names. Where the real numbers will come from is listed per table
 * (`source`) and in docs/concepts/mining-crew-ops-prototype.md § Game data.
 */

export type MaterialGroup = 'ore' | 'gem' | 'salvage';

export interface MiningMaterial {
  readonly id: string;
  /** In-game name (a game string, not UI copy). */
  readonly name: string;
  readonly group: MaterialGroup;
  /** Kinds the material can come from. */
  readonly kinds: readonly WorkOrderKind[];
  /** SAMPLE sell price of the refined (ore) or raw (gem, salvage) material, aUEC per SCU. */
  readonly price: number;
  /** 1 (common) … 5 (rare) — drives the tier dots. SAMPLE. */
  readonly rarity: 1 | 2 | 3 | 4 | 5;
  /** Instability/handling note shown in the explorer, i18n key or null. */
  readonly noteKey: string | null;
}

const SHIP: readonly WorkOrderKind[] = ['ship'];
const HAND: readonly WorkOrderKind[] = ['roc', 'fps'];

export const MINING_MATERIALS: readonly MiningMaterial[] = [
  { id: 'quantanium', name: 'Quantanium', group: 'ore', kinds: SHIP, price: 21000, rarity: 5, noteKey: 'mining.material.note.quantanium' },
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
  readonly name: string;
  /** Yield tier → factor 1 / 0.85 / 0.7 (third-party formula, research § 1). */
  readonly yieldTier: MethodTier;
  /** Cost tier → SAMPLE fee 60 / 110 / 180 aUEC per raw SCU. */
  readonly costTier: MethodTier;
  /** Speed tier → SAMPLE 1.0 / 1.8 / 3.0 minutes per raw SCU. */
  readonly speedTier: MethodTier;
}

/** The nine in-game methods; `records/RefiningProcess` holds exactly nine records (research § 4.2). */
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

export const YIELD_FACTOR: Readonly<Record<MethodTier, number>> = { 1: 1, 2: 0.85, 3: 0.7 };
export const FEE_PER_SCU: Readonly<Record<MethodTier, number>> = { 1: 60, 2: 110, 3: 180 };
export const MINUTES_PER_SCU: Readonly<Record<MethodTier, number>> = { 1: 1, 2: 1.8, 3: 3 };
/** Base recovery before method and station (third-party formula, research § 1). */
export const BASE_RECOVERY = 0.85;

export interface Refinery {
  readonly id: string;
  readonly name: string;
  readonly system: 'stanton' | 'pyro';
  /** SAMPLE station bonus per ore id, as a fraction (+0.06 = +6 %). Missing ore = 0. */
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

/** Per-role split weights (the "per role" share mode). Product decision, not game data. */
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

/** Where each table's real numbers come from (shown in the explorer's "Datenquellen" block). */
export interface DataSourceNote {
  readonly topicKey: string;
  readonly source: string;
  readonly state: 'have' | 'raw' | 'live' | 'crowd';
}

export const DATA_SOURCES: readonly DataSourceNote[] = [
  { topicKey: 'mining.ref.src.lasers', source: 'WeaponMining · SEntityComponentMiningLaserParams (mining.*)', state: 'have' },
  { topicKey: 'mining.ref.src.salvage', source: 'SalvageHead · SCItemSalvageControllerParams (salvage.*)', state: 'have' },
  { topicKey: 'mining.ref.src.materials', source: 'records/ResourceType · MineableElement · CommoditySubtype', state: 'raw' },
  { topicKey: 'mining.ref.src.methods', source: 'records/RefiningProcess (9)', state: 'raw' },
  { topicKey: 'mining.ref.src.prices', source: 'UEX commodities_prices → edge function commodity-prices', state: 'live' },
  { topicKey: 'mining.ref.src.bonus', source: 'UEX refineries_audits / crowd reports', state: 'crowd' },
];

export function materialById(id: string): MiningMaterial | undefined {
  return MINING_MATERIALS.find((m) => m.id === id);
}
export function methodById(id: string | null): RefiningMethod | undefined {
  return id ? REFINING_METHODS.find((m) => m.id === id) : undefined;
}
export function refineryById(id: string | null): Refinery | undefined {
  return id ? REFINERIES.find((r) => r.id === id) : undefined;
}

/** Gems (ROC/FPS) are entered in cSCU; everything else in SCU. */
export function unitOf(kind: WorkOrderKind): 'scu' | 'cscu' {
  return kind === 'roc' || kind === 'fps' ? 'cscu' : 'scu';
}
export function usesRefinery(kind: WorkOrderKind): boolean {
  return kind === 'ship';
}
