// Where every ore stands, how often, in what quality and with which scan signal: read from the Star Citizen Wiki API
// (api.star-citizen.wiki), which publishes the game's own data per patch, and boiled down to one small table.
// Pure except for `ask`, so places.test.ts runs it without a network. Same table as the Verse Companion app
// (wiki-mining.js there); the ids are those of the work orders' reference list.

export interface RockLayer {
  min: number;
  max: number;
  steps: number[];
}
export interface PlaceRock {
  share: number;
  of: string;
  main: boolean;
  layers: RockLayer[];
}
export type PlaceSetting = 'asteroids' | 'cluster' | 'surface' | 'cave';
export interface MiningPlace {
  system: string;
  parent: string;
  names: string[];
  setting: PlaceSetting;
  areas: string[];
  density: number;
  rocks: PlaceRock[];
}
export interface MaterialRow {
  resistance: number;
  instability: number;
  places: MiningPlace[];
}
export interface PlacesTable {
  gameVersion: string;
  materials: Record<string, MaterialRow>;
  signals: Record<string, { signal: number; cluster: [number, number] }>;
}

// deno-lint-ignore no-explicit-any
type Json = any;
/** GET `<api>/<path>` and hand back its `data` field; throws on anything else. */
export type Ask = (path: string) => Promise<Json>;

/** Our id, the in-game name and the wiki's slug of every material that can be mined. */
export const MINEABLE: readonly { id: string; name: string; wiki: string }[] = [
  { id: 'quantanium', name: 'Quantainium', wiki: 'quantainium-raw' },
  { id: 'stileron', name: 'Stileron', wiki: 'stileron-ore' },
  { id: 'savrilium', name: 'Savrilium', wiki: 'savrilium-ore' },
  { id: 'riccite', name: 'Riccite', wiki: 'riccite-ore' },
  { id: 'lindinium', name: 'Lindinium', wiki: 'lindinium-ore' },
  { id: 'ouratite', name: 'Ouratite', wiki: 'raw-ouratite' },
  { id: 'beryl', name: 'Beryl', wiki: 'beryl-raw' },
  { id: 'taranite', name: 'Taranite', wiki: 'taranite-raw' },
  { id: 'borase', name: 'Borase', wiki: 'borase-ore' },
  { id: 'gold', name: 'Gold', wiki: 'gold-ore' },
  { id: 'bexalite', name: 'Bexalite', wiki: 'bexalite-raw' },
  { id: 'laranite', name: 'Laranite', wiki: 'laranite-raw' },
  { id: 'aslarite', name: 'Aslarite', wiki: 'aslarite-raw' },
  { id: 'titanium', name: 'Titanium', wiki: 'titanium-ore' },
  { id: 'tungsten', name: 'Tungsten', wiki: 'tungsten-ore' },
  { id: 'agricium', name: 'Agricium', wiki: 'agricium-ore' },
  { id: 'torite', name: 'Torite', wiki: 'torite-ore' },
  { id: 'hephaestanite', name: 'Hephaestanite', wiki: 'hephaestanite-r' },
  { id: 'tin', name: 'Tin', wiki: 'tin-ore' },
  { id: 'quartz', name: 'Quartz', wiki: 'quartz-raw' },
  { id: 'corundum', name: 'Corundum', wiki: 'corundum-raw' },
  { id: 'copper', name: 'Copper', wiki: 'copper-ore' },
  { id: 'silicon', name: 'Silicon', wiki: 'raw-silicon' },
  { id: 'iron', name: 'Iron', wiki: 'iron-ore' },
  { id: 'aluminum', name: 'Aluminum', wiki: 'aluminum-ore' },
  { id: 'ice', name: 'Pressurized Ice', wiki: 'raw-ice' },
  { id: 'beradom', name: 'Beradom', wiki: 'beradom' },
  { id: 'feynmaline', name: 'Feynmaline', wiki: 'feynmaline' },
  { id: 'glacosite', name: 'Glacosite', wiki: 'glacosite' },
  { id: 'aphorite', name: 'Aphorite', wiki: 'aphorite' },
  { id: 'dolivine', name: 'Dolivine', wiki: 'dolivine' },
  { id: 'hadanite', name: 'Hadanite', wiki: 'hadanite' },
  { id: 'janalite', name: 'Janalite', wiki: 'janalite' },
];

const PARALLEL = 4;
/** Places asked for the signals of their rocks. Five cover every ore today. */
const MAX_SIGNAL_PLACES = 12;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round = (v: unknown, digits: number): number => Number(num(v).toFixed(digits));
const list = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 80) : '');

/** The ore a rock is named after, as our id. */
function rockOre(resource: Json): string {
  const label = text(resource?.label).toLowerCase();
  return MINEABLE.find((m) => m.name.toLowerCase() === label || m.id === label)?.id ?? label;
}

/** Rocks at a place come from a named provider of the game's data: a belt, a surface, a cave, a loose cluster. */
function settingOf(providers: unknown): PlaceSetting {
  const p = list(providers).filter((x): x is string => typeof x === 'string');
  if (p.some((x) => x.startsWith('Loot_Caves'))) return 'cave';
  if (p.some((x) => /Belt|Lagrange|AaronHalo|Ring|AkiroCluster|DeepSpace|Pyro_(Warm|Cool)/.test(x))) return 'asteroids';
  return p.some((x) => x.startsWith('AsteroidCluster')) ? 'cluster' : 'surface';
}

/** The belt around Stanton is filed under the star itself and once more under each of its 50 mining bases. */
function placeName(location: Json, providers: unknown): string | null {
  if (list(providers).includes('HPP_AaronHalo')) return location.type === 'Star' ? 'Aaron Halo' : null;
  const name = text(location.display_name || location.name);
  return /^(ARC|CRU|HUR|MIC) L\d$/.test(name) ? name.replace(' ', '-') : name || null;
}

function rockRow(resource: Json): { density: number; share: number; layers: RockLayer[] } | null {
  const layers: RockLayer[] = [];
  let share = 0;
  let density = 0;
  for (const m of list(resource?.materials)) {
    if (!m || m.is_current !== true) continue;
    share = Math.max(share, num(m.relative_probability));
    density = Math.max(density, num(m.group_probability));
    layers.push({ min: round(m.min_percentage, 1), max: round(m.max_percentage, 1), steps: list(m.quality_quantized_values).map(num).filter((q) => q > 0) });
  }
  return layers.length && share > 0 ? { density: round(density, 4), share: round(share, 4), layers } : null;
}

/** One material's answer -> its places; the same rocks at several places become one row with several names. */
export function mapPlaces(materialId: string, locations: unknown): MiningPlace[] {
  interface Draft extends Omit<MiningPlace, 'names' | 'rocks'> {
    name: string;
    rocks: Map<string, PlaceRock>;
  }
  const byPlace = new Map<string, Draft>();
  for (const loc of list(locations)) {
    if (!loc || typeof loc !== 'object') continue;
    for (const resource of list(loc.resources)) {
      const name = placeName(loc, resource?.provider_names);
      const found = rockRow(resource);
      if (!name || !found) continue;
      const setting = settingOf(resource.provider_names);
      const system = text(loc.system).replace(/ System$/, '');
      const parent = loc.parent_type === 'Star' || !loc.parent_name ? '' : text(loc.parent_name);
      const key = [system, parent, name, setting].join('|');
      const place = byPlace.get(key) ?? { system, parent, name, setting, areas: [], density: 0, rocks: new Map() };
      place.density = Math.max(place.density, found.density);
      place.areas = list(loc.areas).filter((a) => a && num(a.global_modifier) > 1).map((a) => text(a.name));
      // The same rock out of two providers of one place: the better share counts, they are not added up.
      const prev = place.rocks.get(text(resource.key));
      if (!prev || found.share > prev.share) {
        const of = rockOre(resource);
        place.rocks.set(text(resource.key), { share: found.share, of, main: of === materialId, layers: found.layers });
      }
      byPlace.set(key, place);
    }
  }
  const merged = new Map<string, MiningPlace>();
  for (const { name, rocks, ...rest } of byPlace.values()) {
    const row = { ...rest, rocks: [...rocks.values()].sort((a, b) => b.share - a.share || a.of.localeCompare(b.of)) };
    const same = JSON.stringify(row.setting === 'surface' ? [name, row] : row);
    const hit = merged.get(same);
    if (hit) hit.names.push(name);
    else merged.set(same, { ...row, names: [name] });
  }
  return [...merged.values()].map((p) => ({ ...p, names: p.names.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) }));
}

/** Fewest places that show a rock of every ore, so the signals cost a handful of requests. */
function signalPlaces(found: readonly { id: string; at: string[] }[]): string[] {
  const oresAt = new Map<string, Set<string>>();
  for (const { id, at } of found) {
    for (const uuid of at) {
      const set = oresAt.get(uuid) ?? new Set<string>();
      set.add(id);
      oresAt.set(uuid, set);
    }
  }
  const left = new Set(found.map((f) => f.id));
  const picked: string[] = [];
  while (left.size && picked.length < MAX_SIGNAL_PLACES) {
    let best: string | null = null;
    let gain = 0;
    for (const [uuid, ores] of oresAt) {
      const n = [...ores].filter((id) => left.has(id)).length;
      if (n > gain) {
        best = uuid;
        gain = n;
      }
    }
    if (!best) break;
    picked.push(best);
    for (const id of oresAt.get(best) ?? []) left.delete(id);
  }
  return picked;
}

function readSignals(location: Json, into: PlacesTable['signals']): void {
  for (const group of list(location?.resources)) {
    for (const r of list(group?.resources)) {
      const id = rockOre(r);
      if (into[id] || !(num(r?.signature) > 0) || !MINEABLE.some((m) => m.id === id)) continue;
      const c = r.clustering ?? {};
      into[id] = { signal: num(r.signature), cluster: [Math.max(1, num(c.min_size)), Math.max(1, num(c.max_size))] };
    }
  }
}

/** A few at a time. The first failure ends it for all: nothing further is asked for an answer nobody gets. */
async function inTurns<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await work(items[i]);
      } catch (err) {
        next = items.length;
        throw err;
      }
    }
  }));
  return out;
}

/** The live game version the wiki's data is of. */
export async function readVersion(ask: Ask): Promise<string> {
  const version = text((await ask('game-versions/default'))?.code);
  if (!version) throw new Error('wiki names no game version');
  return version;
}

/** The whole table: one request per material and a handful of places for the signals, about 40 in all. */
export async function readTable(ask: Ask, gameVersion: string): Promise<PlacesTable> {
  const found = await inTurns(MINEABLE, async (material) => {
    const data = await ask(`commodities/${material.wiki}`);
    const isOwn = (r: Json) => rockOre(r) === material.id;
    return {
      id: material.id,
      row: { resistance: num(data.resistance), instability: num(data.instability), places: mapPlaces(material.id, data.locations) },
      at: list(data.locations)
        .filter((loc) => typeof loc?.uuid === 'string' && /^[0-9a-f-]{36}$/i.test(loc.uuid) && list(loc.resources).some(isOwn))
        .map((loc) => loc.uuid as string),
    };
  });
  // An answer in a shape nobody knows reads as "no place anywhere": that is a failure, never an empty table.
  if (!found.some(({ row }) => row.places.length)) throw new Error('wiki names no places');
  const signals: PlacesTable['signals'] = {};
  for (const location of await inTurns(signalPlaces(found), (uuid) => ask(`locations/${uuid}?include=resources`))) readSignals(location, signals);
  return { gameVersion, materials: Object.fromEntries(found.map(({ id, row }) => [id, row])), signals };
}

/** What is kept between two requests: the table and when the wiki last said that its version is the live one. */
export interface Stored {
  table: PlacesTable;
  checkedAt: number;
}
export interface Store {
  read(): Promise<Stored | null>;
  write(value: Stored): Promise<void>;
}

/** One request a day asks whether the live version changed. */
export const CHECK_EVERY_MS = 24 * 60 * 60_000;
/** After a failed load the wiki is left alone this long. */
export const REST_MS = 15 * 60_000;

/**
 * The table, from the store while it was checked today; otherwise one request for the version, and the whole table
 * only when the version is new. A failure answers with the stored copy (its `checkedAt` says how old it is); without
 * one it throws. Requests that arrive together share one load.
 */
export function createPlaces(deps: { ask: Ask; store: Store; now?: () => number }) {
  const now = deps.now ?? Date.now;
  let inFlight: Promise<Stored> | null = null;
  let restUntil = 0;
  let memory: Stored | null = null;

  async function load(): Promise<Stored> {
    const kept = memory && now() - memory.checkedAt < CHECK_EVERY_MS ? memory : await deps.store.read();
    if (kept && now() - kept.checkedAt < CHECK_EVERY_MS) return (memory = kept);
    if (now() < restUntil) {
      if (kept) return kept;
      throw new Error('wiki is resting after a failed load');
    }
    try {
      const version = await readVersion(deps.ask);
      const table = kept?.table.gameVersion === version ? kept.table : await readTable(deps.ask, version);
      memory = { table, checkedAt: now() };
      await deps.store.write(memory);
      return memory;
    } catch (err) {
      restUntil = now() + REST_MS;
      if (kept) return kept;
      throw err;
    }
  }

  return (): Promise<Stored> => {
    inFlight ??= load().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}
