// commodity-prices — where a terminal stands and how far two of them are apart (tested in places.test.ts).
//
// UEX's price list (`commodities_prices_all`) names a terminal by id and name only. System, planet, station and
// the largest box come from its `terminals` list, distances from `orbits_distances` (whole Gm between the orbits
// of one star system) and `jump_points`. All three change with a game patch, not with a price report, so they are
// cached far longer than the prices.

/** One terminal of the UEX `terminals` list, as far as a price needs it. */
export interface TerminalInfo {
  id: number;
  /** Star system ("Stanton"). */
  system: string | null;
  /** Station, city or outpost, else the moon / planet / orbit it stands on. */
  place: string | null;
  planet: string | null;
  moon: string | null;
  /** The orbit distances are measured between: a planet with its moons, a Lagrange point, a gateway. */
  orbitId: number | null;
  orbit: string | null;
  /** Largest box the terminal handles, in SCU; null when UEX names none. */
  maxBox: number | null;
  /** The terminal loads the ship for a fee. */
  autoLoad: boolean;
  /** False = UEX marks the terminal as gone from the live game; its last prices are history. */
  available: boolean;
}

/**
 * One distance: two orbit ids, Gm, the index of the game version it was measured in (`versions`) and when UEX last
 * confirmed it (unix seconds, 0 = not named).
 */
export type OrbitLeg = [a: number, b: number, gm: number, version: number, confirmedAt: number];

/** A jump point between two star systems and the orbit it stands on in each. */
export interface JumpLink {
  from: string;
  to: string;
  /** Orbit of the gateway in `from`. */
  exit: number;
  /** Orbit of the gateway in `to`. */
  entry: number;
}

export interface DistancesBody {
  source: 'uex';
  fetchedAt: string;
  cacheSeconds: number;
  orbits: { id: number; name: string; system: string }[];
  /** Game versions the legs name by index; '' = UEX names none. */
  versions: string[];
  legs: OrbitLeg[];
  jumps: JumpLink[];
}

interface UexTerminalRow {
  id?: number;
  id_star_system?: number;
  id_orbit?: number;
  max_container_size?: number;
  is_auto_load?: number;
  is_available_live?: number;
  star_system_name?: string | null;
  planet_name?: string | null;
  orbit_name?: string | null;
  moon_name?: string | null;
  space_station_name?: string | null;
  outpost_name?: string | null;
  city_name?: string | null;
}

interface UexDistanceRow {
  id_star_system_origin?: number;
  id_star_system_destination?: number;
  id_orbit_origin?: number;
  id_orbit_destination?: number;
  /** UEX sends whole Gm as text. */
  distance?: string | number | null;
  game_version?: string | null;
  date_modified?: number | null;
}

interface UexJumpRow {
  id_orbit_origin?: number;
  id_orbit_destination?: number;
  star_system_origin_name?: string | null;
  star_system_destination_name?: string | null;
}

/** A non-empty trimmed name, else null. */
function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}
/** A positive id or size, else null (UEX sends 0 for "none"). */
function positive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/** The `terminals` answer by terminal id, plus the star system ids behind the names. */
export interface TerminalIndex {
  byId: ReadonlyMap<number, TerminalInfo>;
  systemIds: ReadonlyMap<string, number>;
}

export function indexTerminals(rows: unknown): TerminalIndex {
  const byId = new Map<number, TerminalInfo>();
  const systemIds = new Map<string, number>();
  for (const r of Array.isArray(rows) ? (rows as UexTerminalRow[]) : []) {
    if (typeof r?.id !== 'number') continue;
    const system = text(r.star_system_name);
    const planet = text(r.planet_name);
    const moon = text(r.moon_name);
    const orbit = text(r.orbit_name);
    byId.set(r.id, {
      id: r.id,
      system,
      place: text(r.space_station_name) ?? text(r.city_name) ?? text(r.outpost_name) ?? moon ?? planet ?? orbit,
      planet,
      moon,
      orbitId: positive(r.id_orbit),
      orbit,
      maxBox: positive(r.max_container_size),
      autoLoad: r.is_auto_load === 1,
      // Only an explicit 0 says "gone": a row without the field keeps its prices.
      available: r.is_available_live !== 0,
    });
    const systemId = positive(r.id_star_system);
    if (system && systemId) systemIds.set(system, systemId);
  }
  return { byId, systemIds };
}

/** UEX box sizes ("1,2,4,8") as ascending numbers; null when the report names none (never guessed). */
export function boxSizes(raw: unknown): number[] | null {
  if (typeof raw !== 'string') return null;
  const sizes = [...new Set(raw.split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0))];
  return sizes.length ? sizes.sort((a, b) => a - b) : null;
}

/** The star systems a set of terminals stands in, with their UEX ids (one `orbits_distances` call each). */
export function systemsOfTerminals(index: TerminalIndex, terminalIds: Iterable<number>): { name: string; id: number }[] {
  const names = new Set<string>();
  for (const id of terminalIds) {
    const s = index.byId.get(id)?.system;
    if (s) names.add(s);
  }
  return [...names].sort().flatMap((name) => {
    const id = index.systemIds.get(name);
    return id ? [{ name, id }] : [];
  });
}

/**
 * The distances between the orbits `terminalIds` stand on (available terminals only) and the gateways, each pair
 * once (`a < b`), inside one star system. UEX also sends distances across systems; they are the sum of the way to
 * the gateway and the way behind it, so the reader adds the two legs and the jump itself.
 */
export function distancesBody(
  index: TerminalIndex,
  terminalIds: Iterable<number>,
  distanceRows: readonly unknown[],
  jumpRows: unknown,
  now: Date,
  cacheSeconds: number,
): DistancesBody {
  const orbits = new Map<number, { id: number; name: string; system: string }>();
  for (const id of terminalIds) {
    const t = index.byId.get(id);
    if (!t?.available || t.orbitId === null || !t.system) continue;
    orbits.set(t.orbitId, { id: t.orbitId, name: t.orbit ?? t.planet ?? t.place ?? '', system: t.system });
  }
  const jumps: JumpLink[] = [];
  for (const j of Array.isArray(jumpRows) ? (jumpRows as UexJumpRow[]) : []) {
    const from = text(j?.star_system_origin_name);
    const to = text(j?.star_system_destination_name);
    const exit = positive(j?.id_orbit_origin);
    const entry = positive(j?.id_orbit_destination);
    if (from && to && exit && entry) jumps.push({ from, to, exit, entry });
  }
  const wanted = new Set([...orbits.keys(), ...jumps.flatMap((j) => [j.exit, j.entry])]);
  const versions: string[] = [];
  const legs = new Map<string, OrbitLeg>();
  for (const rows of distanceRows) {
    for (const r of Array.isArray(rows) ? (rows as UexDistanceRow[]) : []) {
      if (r?.id_star_system_origin !== r?.id_star_system_destination) continue;
      const from = positive(r?.id_orbit_origin);
      const to = positive(r?.id_orbit_destination);
      const gm = Number(r?.distance);
      if (!from || !to || from === to || !wanted.has(from) || !wanted.has(to) || !Number.isFinite(gm) || gm <= 0) continue;
      const [a, b] = from < to ? [from, to] : [to, from];
      const key = `${a}:${b}`;
      if (legs.has(key)) continue;
      const version = text(r.game_version) ?? '';
      let v = versions.indexOf(version);
      if (v < 0) v = versions.push(version) - 1;
      legs.set(key, [a, b, gm, v, positive(r.date_modified) ?? 0]);
    }
  }
  return {
    source: 'uex',
    fetchedAt: now.toISOString(),
    cacheSeconds,
    orbits: [...orbits.values()].sort((a, b) => a.id - b.id),
    versions,
    legs: [...legs.values()],
    jumps,
  };
}
