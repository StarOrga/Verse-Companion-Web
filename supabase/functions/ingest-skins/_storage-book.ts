// The bucket's books in Postgres (migration 20261231140000_storage_book.sql), used only while the files lie in
// Backblaze B2: sizes without asking the bucket, and a daily share of its calls per purpose.
//
// B2 without a payment method allows 2 500 GET/HEAD (class B) and 2 500 list calls (class C) a day; writes and deletes
// are free. The website needs what is left, so the edge functions together stay far below that.

export type CallKind = 'b' | 'c';
/** Who asks. Every purpose has a share of its own: an upload cannot use up what a reader needs. */
export type Purpose = 'uploads' | 'publish' | 'reads' | 'check' | 'translate' | 'translate-mb';

/**
 * Calls per UTC day. Sum: 1 450 of 2 500 class B, 1 300 of 2 500 class C; the website's busiest days need ~300 with a
 * shared cache (2026-12-23: 2 035 reads of 155 files). `translate-mb` counts megabytes, not calls: 1 GB of download a day
 * is the third limit, and the translator's packs are the only large thing a function reads.
 */
export const DAILY_SHARE: Record<Purpose, Record<CallKind, number>> = {
  uploads: { b: 400, c: 200 },
  publish: { b: 200, c: 600 },
  reads: { b: 150, c: 100 },
  check: { b: 0, c: 100 },
  translate: { b: 700, c: 300 },
  'translate-mb': { b: 400, c: 0 },
};

/** Today's share is used up. Transient by nature: the same call works again after 00:00 UTC. */
export class StorageShareError extends Error {
  constructor(who: Purpose, kind: CallKind) {
    super(`today's share of storage ${kind === 'b' ? 'reads' : 'list calls'} for ${who} is used up (resets 00:00 UTC)`);
    this.name = 'StorageShareError';
  }
}

export interface StorageBook {
  /** Books `n` calls or throws StorageShareError. `leave` = calls of the share this one must not touch. */
  spend(kind: CallKind, n?: number, leave?: number): Promise<void>;
  sizes(keys: string[]): Promise<Map<string, number>>;
  under(prefix: string): Promise<Map<string, number>>;
  record(objects: Map<string, number>): Promise<void>;
  forget(keys: string[]): Promise<void>;
  /** Size of the whole bucket at the last daily listing, null before the first one. */
  total(): Promise<{ bytes: number; at: number } | null>;
}

const TIMEOUT_MS = 10_000;

/** The books through PostgREST with the function's own service key. */
export function storageBook(url: string, serviceKey: string, who: Purpose, fetchImpl: typeof fetch = fetch): StorageBook {
  const call = async (path: string, body?: unknown): Promise<unknown> => {
    const res = await fetchImpl(`${url}/rest/v1/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`storage book ${path.split('?')[0]} failed: HTTP ${res.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  const toMap = (v: unknown) => new Map(Object.entries((v ?? {}) as Record<string, number>).map(([k, n]) => [k, Number(n)]));
  return {
    async spend(kind, n = 1, leave = 0) {
      const ok = await call('rpc/storage_spend', { p_who: who, p_kind: kind, p_n: n, p_limit: DAILY_SHARE[who][kind] - leave });
      if (ok !== true) throw new StorageShareError(who, kind);
    },
    sizes: async (keys) => (keys.length ? toMap(await call('rpc/storage_sizes', { p_keys: keys })) : new Map()),
    under: async (prefix) => toMap(await call('rpc/storage_under', { p_prefix: prefix })),
    async record(objects) {
      if (objects.size) await call('rpc/storage_record', { p_objects: Object.fromEntries(objects) });
    },
    async forget(keys) {
      if (keys.length) await call('rpc/storage_forget', { p_keys: keys });
    },
    async total() {
      const row = ((await call('storage_state?select=bytes,checked_at&id=eq.1')) as { bytes: number; checked_at: string }[])[0];
      return row ? { bytes: Number(row.bytes), at: Date.parse(row.checked_at) } : null;
    },
  };
}
