// Counter per key over a sliding window, in the memory of one edge worker. Honest limit: not distributed, several
// warm workers each count on their own and a retired one forgets. Enough to stop one caller from draining a shared
// quota; nothing is stored. Used by ingest-telemetry, uex-proxy and commodity-prices.

const MAX_TRACKED_KEYS = 5000;

export class RateLimiter {
  private hits = new Map<string, { at: number; n: number }[]>();
  private limit: number;
  private windowMs: number;
  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  /** Counts `n` events for `key`; false = over the limit (nothing counted). */
  take(key: string, n: number, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((h) => now - h.at < this.windowMs);
    const used = recent.reduce((s, h) => s + h.n, 0);
    if (used + n > this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push({ at: now, n });
    this.hits.set(key, recent);
    if (this.hits.size > MAX_TRACKED_KEYS) {
      for (const [k, v] of this.hits) if (!v.some((h) => now - h.at < this.windowMs)) this.hits.delete(k);
    }
    return true;
  }

  /** Whole seconds until the oldest counted event of `key` leaves the window (at least 1): the `retry-after` of a refusal. */
  retryAfterSeconds(key: string, now = Date.now()): number {
    const oldest = this.hits.get(key)?.find((h) => now - h.at < this.windowMs)?.at ?? now - this.windowMs;
    return Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
  }
}
