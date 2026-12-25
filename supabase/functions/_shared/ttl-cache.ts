// In-memory TTL cache of one edge worker, bounded by entry count (oldest out first).
// Used by commodity-prices, uex-proxy and starscape-summary; a retired worker loses it, which only costs a refetch.

export class TtlCache<T> {
  private readonly store = new Map<string, { at: number; value: T }>();
  private readonly ttlMs: number;
  private readonly max: number;
  constructor(ttlMs: number, max = 200) {
    this.ttlMs = ttlMs;
    this.max = max;
  }
  get(key: string, nowMs: number): T | undefined {
    const hit = this.store.get(key);
    if (!hit || nowMs - hit.at > this.ttlMs) return undefined;
    return hit.value;
  }
  /** The entry even past its TTL, as long as it is younger than `maxAgeMs`; the stale fallback reads it. */
  getStale(key: string, nowMs: number, maxAgeMs: number): T | undefined {
    const hit = this.store.get(key);
    if (!hit || nowMs - hit.at > maxAgeMs) return undefined;
    return hit.value;
  }
  set(key: string, value: T, nowMs: number): void {
    if (this.store.size >= this.max) this.store.delete(this.store.keys().next().value as string);
    this.store.set(key, { at: nowMs, value });
  }
}

/**
 * Read-through on a TtlCache: a fresh entry is served, concurrent misses share one build, and a value
 * `keep` turns down (an error answer, an empty card) goes out once without being stored.
 */
export function createReadThrough<T>(cache: TtlCache<T>, keep: (value: T) => boolean = () => true, now: () => number = Date.now) {
  const inFlight = new Map<string, Promise<T>>();
  return async (key: string, build: () => Promise<T>): Promise<T> => {
    const hit = cache.get(key, now());
    if (hit !== undefined) return hit;
    let pending = inFlight.get(key);
    if (!pending) {
      pending = build()
        .then((value) => {
          if (keep(value)) cache.set(key, value, now());
          return value;
        })
        .finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending;
  };
}
