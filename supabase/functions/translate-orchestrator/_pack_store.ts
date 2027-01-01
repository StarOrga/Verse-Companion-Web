// The translator's files with few calls to the bucket (Backblaze B2: 2 500 reads and 2 500 lists a day, storage.md).
//
// The state machine reads small files: one slice a hash digit of the TM, the next a shard of the English table. On
// 2026-12-29 that were ~31 000 reads. A worker that lives for minutes (worker.ts) needs each file once, and most of
// them come together: files of one group (a language's TM, a job, a table of a build) also lie in ONE pack.
//
//   * The single files stay the truth. Every write goes to the bucket before it counts as done (writes are free), so
//     a run that dies loses nothing: the next one finds a pack that is behind and reads what differs one by one.
//   * A packed copy counts only while its MD5 is the ETag the bucket lists for that key. Shards of a string table
//     never change under their key and need no such check.
//   * One listing per run replaces "is it there?": a file that is not listed is not asked for.
//   * Overlays and the index files of the tables are read directly; the latter are remembered for five minutes.

import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Store } from './_io.ts';

export interface RemoteObject { key: string; size: number; etag?: string; modified?: string }
/** The bucket. `get` answers null for a missing object. */
export interface Remote {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, body: string | Uint8Array<ArrayBuffer>): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<RemoteObject[]>;
}

export interface PackStore extends Store {
  /** Writes the packs whose content changed and drops those nobody needs any more. A pack that cannot be written costs
   *  only reads later, so it is counted, not thrown. */
  save(): Promise<{ saved: number; dropped: number; failed: number }>;
}

export const PACK_PREFIX = 'translation-pack/';
const LISTED = 'translation-';
const INDEX_TTL_MS = 5 * 60_000;
/** A packed table no run has read for this long is dropped (a day of use writes it anew, so its date tells). */
const TABLE_KEEP_DAYS = 21;

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** The pack a key belongs to; null = always asked for directly. */
export function groupOf(key: string): string | null {
  const [root, a, b, gen, shard] = key.split('/');
  if (root === 'translation-tm') return `tm-${a}`;
  if (root === 'translation-work') return a.startsWith('learn') || a === 'cards' ? 'work-learn' : `work-${a}`;
  // codex-locale/<build>/<lang>/<gen>/<shard>.json; the index has no generation.
  if (root === 'codex-locale' && gen && shard) return `table-${a}-${b}`;
  return null;
}
const packKey = (group: string) => `${PACK_PREFIX}${group}.gz`;
const isTable = (group: string) => group.startsWith('table-');

interface Group { files: Map<string, string>; dirty: boolean; used: string }

export function packStore(remote: Remote, opts: { now?: () => Date; onRestore?: (bytes: number) => Promise<void> } = {}): PackStore {
  const now = opts.now ?? (() => new Date());
  const groups = new Map<string, Promise<Group>>();
  const indexes = new Map<string, { at: number; text: string | null }>();
  let listing: Promise<Map<string, RemoteObject>> | null = null;

  // A failed load is forgotten, so the next call tries again.
  const listed = () => (listing ??= remote.list(LISTED).then((l) => new Map(l.map((o) => [o.key, o])))
    .catch((e) => { listing = null; throw e; }));

  async function restore(group: string): Promise<Group> {
    const all = await listed();
    const out: Group = { files: new Map(), dirty: false, used: '' };
    const pack = all.get(packKey(group));
    if (!pack) return out;
    await opts.onRestore?.(pack.size);
    const bytes = await remote.get(pack.key);
    if (!bytes) return out;
    let data: { used: string; files: [string, string][] };
    try {
      data = JSON.parse(gunzipSync(bytes).toString('utf8'));
    } catch {
      return { ...out, dirty: true }; // unreadable: the single files are the truth
    }
    out.used = data.used;
    for (const [key, text] of data.files) {
      if (isTable(group) || all.get(key)?.etag === md5(text)) out.files.set(key, text);
      else out.dirty = true;
    }
    return out;
  }
  const open = (group: string) => {
    let g = groups.get(group);
    if (!g) {
      g = restore(group).catch((e) => { groups.delete(group); throw e; });
      groups.set(group, g);
    }
    return g;
  };

  async function text(key: string): Promise<string | null> {
    const fetchText = async () => {
      const bytes = await remote.get(key);
      return bytes ? new TextDecoder().decode(bytes) : null;
    };
    const group = groupOf(key);
    if (!group) {
      if (!/^codex-locale\/.+\/index\.json$/.test(key)) return fetchText();
      const hit = indexes.get(key);
      if (hit && now().getTime() - hit.at < INDEX_TTL_MS) return hit.text;
      const t = await fetchText();
      indexes.set(key, { at: now().getTime(), text: t });
      return t;
    }
    if (!isTable(group) && !(await listed()).has(key)) return null;
    const g = await open(group);
    if (isTable(group) && g.used !== dayOf(now())) Object.assign(g, { used: dayOf(now()), dirty: true });
    const hit = g.files.get(key);
    if (hit !== undefined) return hit;
    const t = await fetchText();
    if (t !== null) {
      g.files.set(key, t);
      g.dirty = true;
    }
    return t;
  }

  async function write(key: string, body: string): Promise<void> {
    await remote.put(key, body);
    indexes.delete(key);
    if (!key.startsWith(LISTED)) return;
    (await listed()).set(key, { key, size: body.length, etag: md5(body) });
    const group = groupOf(key);
    if (!group) return;
    const g = await open(group);
    g.files.set(key, body);
    g.dirty = true;
  }

  return {
    async getJson(key) {
      const t = await text(key);
      return t === null ? null : JSON.parse(t);
    },
    putJson: (key, value) => write(key, JSON.stringify(value)),
    putText: write,
    async deleteKey(key) {
      const group = groupOf(key);
      const all = key.startsWith(LISTED) ? await listed() : null;
      if (all && !all.has(key)) return;
      await remote.delete(key);
      all?.delete(key);
      // An unopened pack may keep the file: it is not listed any more, so it does not count.
      const g = group ? await groups.get(group) : undefined;
      if (g?.files.delete(key)) g.dirty = true;
    },
    async list(prefix) {
      if (!prefix.startsWith(LISTED)) return (await remote.list(prefix)).map((o) => o.key);
      return [...(await listed()).keys()].filter((k) => k.startsWith(prefix) && !k.startsWith(PACK_PREFIX));
    },
    async save() {
      if (!listing) return { saved: 0, dropped: 0, failed: 0 };
      const all = await listed();
      let saved = 0;
      let dropped = 0;
      let failed = 0;
      for (const [name, p] of groups) {
        const g = await p.catch(() => null);
        if (!g?.dirty || !g.files.size) continue;
        const body = gzipSync(JSON.stringify({ used: g.used || dayOf(now()), files: [...g.files] }));
        g.dirty = false; // before the write: a file that changes meanwhile marks it again
        try {
          await remote.put(packKey(name), new Uint8Array(body));
          all.set(packKey(name), { key: packKey(name), size: body.byteLength });
          saved++;
        } catch {
          g.dirty = true;
          failed++;
        }
      }
      // Packs without a file of their own left: a job that was swept, a table no run reads any more.
      const alive = new Set([...all.keys()].filter((k) => !k.startsWith(PACK_PREFIX)).map(groupOf));
      const oldest = now().getTime() - TABLE_KEEP_DAYS * 86_400_000;
      for (const o of [...all.values()].filter((x) => x.key.startsWith(PACK_PREFIX))) {
        const name = o.key.slice(PACK_PREFIX.length, -'.gz'.length);
        const written = o.modified ? Date.parse(o.modified) : now().getTime();
        if (isTable(name) ? written >= oldest : alive.has(name)) continue;
        try {
          await remote.delete(o.key);
          all.delete(o.key);
          dropped++;
        } catch {
          failed++;
        }
      }
      return { saved, dropped, failed };
    },
  };
}
