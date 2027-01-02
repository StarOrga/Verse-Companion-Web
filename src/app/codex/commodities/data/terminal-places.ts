// Where the trading terminals stand and how far their orbits are apart, as the price proxy reports them
// (`?list=prices` → `terminals`, `?list=distances`). Pure, tested in terminal-places.spec.ts.

/** One terminal of the price list. */
export interface TerminalInfo {
  readonly id: number;
  readonly system: string | null;
  /** Station, city or outpost, else the moon / planet / orbit. */
  readonly place: string | null;
  readonly planet: string | null;
  readonly moon: string | null;
  /** What distances are measured between: a planet with its moons, a Lagrange point, a gateway. */
  readonly orbitId: number | null;
  readonly orbit: string | null;
  /** Largest box the terminal handles in SCU; null = UEX names none. */
  readonly maxBox: number | null;
  /** The terminal loads the ship for a fee. */
  readonly autoLoad: boolean;
  /** False = gone from the live game; its last prices are history. */
  readonly available: boolean;
}

export interface JumpLink {
  readonly from: string;
  readonly to: string;
  readonly exit: number;
  readonly entry: number;
}

/** Whole Gm between two orbits, the patch the figure comes from ('' = not named) and when UEX last confirmed it. */
export interface OrbitDistance {
  readonly gm: number;
  readonly version: string;
  readonly at: string | null;
}

/** Distances between orbits of one star system, and the jump points between systems. */
export interface OrbitMap {
  distance(a: number, b: number): OrbitDistance | null;
  /** Every way to jump from one star system to another without passing a system twice, as chains of jump points. */
  chains(from: string, to: string): readonly (readonly JumpLink[])[];
  readonly size: number;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const pos = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** The `terminals` of a price answer by id; anything malformed is left out. */
export function readTerminals(raw: unknown): ReadonlyMap<number, TerminalInfo> {
  const out = new Map<number, TerminalInfo>();
  for (const t of Array.isArray(raw) ? (raw as Partial<Record<keyof TerminalInfo, unknown>>[]) : []) {
    const id = pos(t?.id);
    if (id === null) continue;
    out.set(id, {
      id,
      system: str(t.system),
      place: str(t.place),
      planet: str(t.planet),
      moon: str(t.moon),
      orbitId: pos(t.orbitId),
      orbit: str(t.orbit),
      maxBox: pos(t.maxBox),
      autoLoad: t.autoLoad === true,
      available: t.available !== false,
    });
  }
  return out;
}

/** The `?list=distances` answer as a lookup; null when it carries no distance. */
export function readOrbitMap(raw: unknown): OrbitMap | null {
  const body = raw as { legs?: unknown; versions?: unknown; jumps?: unknown } | null;
  const versions = Array.isArray(body?.versions) ? body.versions.map((v) => (typeof v === 'string' ? v : '')) : [];
  const legs = new Map<string, OrbitDistance>();
  for (const l of Array.isArray(body?.legs) ? (body.legs as unknown[]) : []) {
    if (!Array.isArray(l)) continue;
    const [a, b, gm, v, at] = l as unknown[];
    if (pos(a) === null || pos(b) === null || pos(gm) === null) continue;
    legs.set(keyOf(a as number, b as number), {
      gm: gm as number,
      version: versions[v as number] ?? '',
      at: pos(at) === null ? null : new Date((at as number) * 1000).toISOString(),
    });
  }
  if (!legs.size) return null;
  const jumps = (Array.isArray(body?.jumps) ? (body.jumps as Partial<Record<keyof JumpLink, unknown>>[]) : []).flatMap((j): JumpLink[] => {
    const from = str(j?.from);
    const to = str(j?.to);
    const exit = pos(j?.exit);
    const entry = pos(j?.entry);
    return from && to && exit && entry ? [{ from, to, exit, entry }] : [];
  });
  const memo = new Map<string, readonly (readonly JumpLink[])[]>();
  const walk = (at: string, to: string, seen: readonly string[]): JumpLink[][] =>
    at === to
      ? [[]]
      : jumps
          .filter((j) => j.from === at && !seen.includes(j.to))
          .flatMap((j) => walk(j.to, to, [...seen, j.to]).map((rest) => [j, ...rest]));
  return {
    size: legs.size,
    distance: (a, b) => legs.get(keyOf(a, b)) ?? null,
    chains: (from, to) => {
      const key = `${from}>${to}`;
      let hit = memo.get(key);
      if (!hit) memo.set(key, (hit = walk(from, to, [from])));
      return hit;
    },
  };
}

function keyOf(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}
