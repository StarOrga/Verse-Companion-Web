import type { DataStand } from '../../../shared/data-age/data-age';
import { MATERIALS } from '../../mining/data/work-order-reference';

/**
 * The static tables of mining and salvage that the work orders' reference list does not hold: scan signals, debris
 * and what players measured at wrecks. Every table names its stand (patch, day, source), and the pages show it next to
 * the value (docs/features/data-age.md). Nothing here is calculated. Where the game data of the current patch answers
 * (`MiningPlacesService`, `MiningGearService`) it wins; these are what stands in while it cannot be read.
 * Same rows as the Verse Companion app (`modules/shared/industry/data/*.json`); method and sources:
 * docs/features/industry.md.
 */
export type OreKind = 'ship' | 'roc' | 'fps';
export type OreTier = 'legendary' | 'epic' | 'rare' | 'uncommon' | 'common';

/** What the scanner and the laser meet, per material of the reference list. */
export interface OreFacts {
  readonly id: string;
  readonly kind: OreKind;
  readonly tier: OreTier | null;
  /** Scan signal of ONE rock. */
  readonly signal: number;
  /** Fewest and most rocks the game puts together. */
  readonly cluster: readonly [number, number];
  /** Share of the laser power the rock swallows (0.5 = 50 %, negative helps). */
  readonly resistance: number;
  readonly instability: number;
}

/** Stand of {@link ORE_FACTS} and {@link DEBRIS}: game data, published by the Star Citizen Wiki API. */
export const ORE_STAND: DataStand = { gameVersion: '5.0', at: '2027-01-01T00:00:00.000Z', source: 'sc-wiki' };

export const ORE_FACTS: readonly OreFacts[] = [
  { id: 'quantanium', kind: 'ship', tier: 'legendary', signal: 3170, cluster: [2, 2], resistance: 0.95, instability: 1000 },
  { id: 'stileron', kind: 'ship', tier: 'legendary', signal: 3185, cluster: [2, 2], resistance: 0.6, instability: 870 },
  { id: 'savrilium', kind: 'ship', tier: 'legendary', signal: 3200, cluster: [2, 2], resistance: 0.95, instability: 1000 },
  { id: 'riccite', kind: 'ship', tier: 'epic', signal: 3385, cluster: [2, 3], resistance: 0.95, instability: 850 },
  { id: 'lindinium', kind: 'ship', tier: 'epic', signal: 3400, cluster: [2, 3], resistance: 0.95, instability: 1000 },
  { id: 'ouratite', kind: 'ship', tier: 'epic', signal: 3370, cluster: [2, 3], resistance: 0.6, instability: 600 },
  { id: 'beryl', kind: 'ship', tier: 'rare', signal: 3540, cluster: [2, 4], resistance: 0.65, instability: 350 },
  { id: 'taranite', kind: 'ship', tier: 'rare', signal: 3555, cluster: [2, 4], resistance: 0.5, instability: 700 },
  { id: 'borase', kind: 'ship', tier: 'rare', signal: 3570, cluster: [2, 4], resistance: 0.3, instability: 40 },
  { id: 'gold', kind: 'ship', tier: 'rare', signal: 3585, cluster: [2, 4], resistance: 0.5, instability: 550 },
  { id: 'bexalite', kind: 'ship', tier: 'rare', signal: 3600, cluster: [2, 4], resistance: 0.6, instability: 600 },
  { id: 'laranite', kind: 'ship', tier: 'uncommon', signal: 3825, cluster: [3, 5], resistance: 0.5, instability: 400 },
  { id: 'aslarite', kind: 'ship', tier: 'uncommon', signal: 3840, cluster: [3, 5], resistance: 0.5, instability: 700 },
  { id: 'titanium', kind: 'ship', tier: 'uncommon', signal: 3855, cluster: [3, 5], resistance: 0.1, instability: 0 },
  { id: 'tungsten', kind: 'ship', tier: 'uncommon', signal: 3870, cluster: [3, 5], resistance: -0.4, instability: 0 },
  { id: 'agricium', kind: 'ship', tier: 'uncommon', signal: 3885, cluster: [3, 5], resistance: 0.5, instability: 350 },
  { id: 'torite', kind: 'ship', tier: 'uncommon', signal: 3900, cluster: [3, 5], resistance: 0.25, instability: 550 },
  { id: 'hephaestanite', kind: 'ship', tier: 'common', signal: 4180, cluster: [4, 6], resistance: -0.3, instability: 400 },
  { id: 'tin', kind: 'ship', tier: 'common', signal: 4195, cluster: [4, 6], resistance: -0.2, instability: 0 },
  { id: 'quartz', kind: 'ship', tier: 'common', signal: 4210, cluster: [4, 6], resistance: -0.7, instability: 50 },
  { id: 'corundum', kind: 'ship', tier: 'common', signal: 4225, cluster: [4, 6], resistance: 0.1, instability: 50 },
  { id: 'copper', kind: 'ship', tier: 'common', signal: 4240, cluster: [4, 6], resistance: -0.7, instability: 50 },
  { id: 'silicon', kind: 'ship', tier: 'common', signal: 4255, cluster: [4, 6], resistance: -0.2, instability: 50 },
  { id: 'iron', kind: 'ship', tier: 'common', signal: 4270, cluster: [4, 6], resistance: -0.4, instability: 50 },
  { id: 'aluminum', kind: 'ship', tier: 'common', signal: 4285, cluster: [4, 6], resistance: -0.4, instability: 0 },
  { id: 'ice', kind: 'ship', tier: 'common', signal: 4300, cluster: [4, 6], resistance: -0.5, instability: 0 },
  { id: 'beradom', kind: 'roc', tier: null, signal: 4000, cluster: [10, 21], resistance: 0, instability: 0 },
  { id: 'feynmaline', kind: 'roc', tier: null, signal: 4000, cluster: [10, 25], resistance: 0, instability: 200 },
  { id: 'glacosite', kind: 'roc', tier: null, signal: 4000, cluster: [10, 21], resistance: 0.1, instability: 0 },
  { id: 'aphorite', kind: 'fps', tier: null, signal: 3000, cluster: [10, 21], resistance: 0, instability: 0 },
  { id: 'dolivine', kind: 'fps', tier: null, signal: 3000, cluster: [10, 21], resistance: 0.1, instability: 0 },
  { id: 'hadanite', kind: 'fps', tier: null, signal: 3000, cluster: [10, 25], resistance: 0, instability: 200 },
  { id: 'janalite', kind: 'fps', tier: null, signal: 3000, cluster: [10, 25], resistance: 0.3, instability: 300 },
];

/** Hull panels and wrecks answer the scanner too. */
export interface DebrisFacts {
  readonly id: string;
  readonly signal: number;
  readonly cluster: readonly [number, number];
  /** A ship of that size (a game name, not UI copy). */
  readonly example: string | null;
}
export const DEBRIS: readonly DebrisFacts[] = [
  { id: 'panel', signal: 2000, cluster: [1, 15], example: null },
  { id: 'wreck-small', signal: 1700, cluster: [1, 1], example: 'Avenger Titan' },
  { id: 'wreck-medium', signal: 1850, cluster: [1, 1], example: 'Ares Inferno' },
  { id: 'wreck-large', signal: 2400, cluster: [1, 1], example: 'C2 Hercules' },
  { id: 'wreck-capital', signal: 3000, cluster: [1, 1], example: '890 Jump' },
];

/** Stand of {@link RMC_MEASURED} and {@link RAW_BY_SALVAGER}: measured by players (Citizen Starter Guide, for 5.0). */
export const SALVAGE_STAND: DataStand = { gameVersion: '5.0', at: '2027-01-01T00:00:00.000Z', source: 'community' };
/** Stand of the order at a wreck: Star Citizen Wiki, "Salvage" (CC BY-SA 4.0). */
export const ORDER_STAND: DataStand = { gameVersion: '4.10', at: '2026-12-28T00:00:00.000Z', source: 'community' };

/** Hull material of a full scrape, lightest hull first. */
export const RMC_MEASURED: readonly { readonly className: string; readonly massKg: number; readonly scuMin: number; readonly scuMax: number }[] = [
  { className: 'AEGS_Gladius', massKg: 48552, scuMin: 1.5, scuMax: 1.5 },
  { className: 'DRAK_Cutlass_Black', massKg: 242177, scuMin: 6, scuMax: 7 },
  { className: 'RSI_Constellation_Andromeda_GS', massKg: 367247, scuMin: 9, scuMax: 9 },
  { className: 'DRAK_Caterpillar', massKg: 1508063, scuMin: 20, scuMax: 20 },
  { className: 'AEGS_Hammerhead_GS', massKg: 4542311, scuMin: 55, scuMax: 55 },
];

/** Which raw structural material a salvage ship makes out of a hull (ids of the reference list). */
export const RAW_BY_SALVAGER: readonly { readonly className: string; readonly material: string }[] = [
  { className: 'RSI_Salvation', material: 'cm-rubble' },
  { className: 'DRAK_Vulture', material: 'cm-rubble' },
  { className: 'MISC_Fortune', material: 'cm-rubble' },
  { className: 'ARGO_MOTH', material: 'cm-pebbles' },
  { className: 'GAMA_Hyun', material: 'cm-pebbles' },
  { className: 'AEGS_Reclaimer', material: 'cm-salvage' },
];

/** The steps at a wreck in the order of the game: taking the frame apart destroys every part still inside. */
export const WRECK_STEPS = ['secure', 'parts', 'hull', 'frame'] as const;
export type WreckStep = (typeof WRECK_STEPS)[number];

const FACTS = new Map(ORE_FACTS.map((o) => [o.id, o]));
export const oreFacts = (id: string): OreFacts | undefined => FACTS.get(id);

/** "Quantainium (Raw)", "Raw Ice", "quantanium" -> one comparable form. */
export function materialKey(name: string | null | undefined): string {
  const key = (name ?? '').toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\((raw|ore|r)\)/g, '')
    .replace(/\b(raw|ore|pressurized)\b/g, '')
    .replace(/\bconstruction material (rubble|salvage|pebbles)\b/, 'construction $1')
    .replace(/\bconstruction pieces\b/, 'construction pebbles')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return key === 'quantanium' ? 'quantainium' : key;
}

const BY_KEY = new Map<string, string>();
for (const m of MATERIALS) for (const k of [m.name, m.id]) BY_KEY.set(materialKey(k), m.id);

/** A name from the player's own list, the storage or another data set -> the id of the reference list, or null. */
export const materialIdByName = (name: string | null | undefined): string | null => BY_KEY.get(materialKey(name)) ?? null;
