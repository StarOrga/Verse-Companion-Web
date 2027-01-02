import type { ShipModuleSection } from '../ship-module-sections';
import type { HoloSurface } from './codex-holo-hotkeys';

// The vocabulary of the Holotable's bottom row: views, parts filters and deck chips, with their icons.

/** What the bottom row shows (concept holotisch-feinschliff C6): the Akte, the cargo view, or one of the table's surfaces. */
export type HoloView = 'akte' | 'cargo' | HoloSurface;
/** The parts filters of the bottom row (multi-select; "Alle Teile" is the hotspot scope on top). */
export type HoloPartFilter = 'weapons' | 'missiles' | 'components' | 'other';

export const PART_FILTER_OF: Readonly<Record<ShipModuleSection, HoloPartFilter>> = {
  weapons: 'weapons',
  remoteTurrets: 'weapons',
  mannedTurrets: 'weapons',
  pod: 'weapons',
  missiles: 'missiles',
  shields: 'components',
  powerPlants: 'components',
  quantum: 'components',
  radar: 'components',
  coolers: 'components',
  lifeSupport: 'components',
  countermeasures: 'other',
  structure: 'other',
};
export const ALL_PART_FILTERS: readonly HoloPartFilter[] = ['weapons', 'missiles', 'components', 'other'];
export const PART_FILTER_CHIPS: readonly { id: HoloPartFilter; labelKey: string }[] = [
  { id: 'weapons', labelKey: 'codex.holo.stage.filterWeapons' },
  { id: 'missiles', labelKey: 'codex.holo.stage.filterMissiles' },
  { id: 'components', labelKey: 'codex.holo.stage.filterComponents' },
  { id: 'other', labelKey: 'codex.holo.stage.filterOther' },
];

/** One thumbnail of the bottom row's „Ansicht“ group. */
export interface ViewThumb {
  id: string;
  labelKey: string | null;
  label: string;
  disabledKey: string | null;
  icon: { box: string; paths: readonly string[] };
  view: HoloView;
}

/** The deck filter's value for "every deck equal" (3D only); null = the hull. */
export const ALL_DECKS = '*';

/** One chip of the „Deck · Filter“ row (concept 20261117-1810 B1). */
export interface DeckFilterChip {
  /** null = Alle (the hull), `ALL_DECKS` = every deck in 3D, else the deck's key. */
  key: string | null;
  id: string;
  labelKey: string | null;
  label: string;
  /** SCU located on the deck (> 0 shows on the chip). */
  scu: number;
  sub: string;
  disabledKey: string | null;
}
const HULL_TOP = 'M400 26 L432 130 L560 250 L560 292 L448 262 L438 340 L470 372 L470 390 L400 376 L330 390 L330 372 L362 340 L352 262 L240 292 L240 250 L368 130 Z';
export const VIEW_ICONS: Readonly<Record<HoloView, { box: string; paths: readonly string[] }>> = {
  akte: { box: '0 0 60 36', paths: ['M26 9 L46 20 L42 25 L28 21 L16 25 L14 20 Z'] },
  cargo: { box: '0 0 60 36', paths: ['M12 11 H29 V27 H12 Z', 'M31 11 H48 V18 H31 Z', 'M31 20 H39 V27 H31 Z', 'M41 20 H48 V27 H41 Z'] },
  '3d': { box: '0 0 60 36', paths: ['M30 5 L47 21 L43 27 L30 22 L17 27 L13 21 Z', 'M30 9 L33 20 L27 20 Z'] },
  simple: { box: '0 0 800 420', paths: [HULL_TOP, 'M400 102 a18 18 0 1 0 0.1 0 Z', 'M300 222 a18 18 0 1 0 0.1 0 Z', 'M500 222 a18 18 0 1 0 0.1 0 Z'] },
  top: { box: '0 0 800 420', paths: [HULL_TOP] },
  side: { box: '0 0 60 36', paths: ['M6 20 L22 15 L44 14 L54 19 L44 23 L12 23 Z'] },
  front: { box: '0 0 60 36', paths: ['M30 11 L40 17 L53 19 L40 22 L30 26 L20 22 L7 19 L20 17 Z'] },
};
