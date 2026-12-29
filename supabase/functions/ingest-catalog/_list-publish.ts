// Publishes one build's catalog lists to R2 (layout: _list-snapshots.ts).
// The tables stay the source and the client's fallback: nothing is deleted
// from the database here.
//
// Order, each step only after the previous one succeeded:
//   1. per kind: read the rows in pages, build ONE file, PUT it, drop it
//      (never two kinds' rows at once - this function has died of OOM, 546). A page is
//      read as class names first, then as rows by name (rowsOfPage), and every database
//      read is tried again on a statement timeout (retryingReads)
//   2. facets.json from the facet RPC
//   2b. missile, weapon-rank, component-rank, names-de: same one-file-at-a-time rule, but a
//      failure of one only logs, leaves the name out of the index and lists it in
//      `failed` (the client treats a missing name as "not published" -> database)
//   3. read one file of the NEW generation back through the PUBLIC Worker (not the
//      index: it is cached for 5 min); a miss stops here - no index, no GC
//   3b. read the bucket's index: when it already names a NEWER generation, a
//      concurrent publish finished first and its GC has removed this one's files -
//      stop without an index (`superseded`), or the index would point at nothing
//   4. index.json LAST, so a reader never sees an index pointing at missing files
//   5. read the index back from R2 itself (the bucket, not the Worker)
//   6. GC: delete only generations OLDER than this publish's own that the index
//      read back does not name. newGen() is base-36 milliseconds, so numeric order
//      is time order; a concurrent publish's newer generation is never touched.
//   7. rank-parts (_rank-parts.ts) into the publish that is now live: the parts named by
//      the stock loadouts that passed through while ship-rank was built (no second read
//      of the ships), the file, then the index once more with its entry. It is by far
//      the heaviest read, so it comes after everything else: a failure, or a worker
//      killed over it, costs only this file (`failed`, or simply not in the index).
// A failure before step 4 leaves the old index and the old generation alone.

import {
  EXTRA_ROW_FILES,
  FACET_KINDS,
  LIST_FILES,
  LIST_KINDS,
  NAMES_DE,
  RANK_PAGED,
  germanNameOf,
  namesDeFileJson,
  type FileName,
  type ListKind,
  type ListName,
  type ListRow,
  type ListsIndex,
  GEN_RE,
  facetsFileJson,
  indexJson,
  isListsIndex,
  kindFileJson,
  listsDir,
  listsFileKey,
  listsIndexKey,
  newGen,
  rowToArray,
} from './_list-snapshots.ts';

import { PAYLOAD_ALIAS, RANK_PAGE } from './_list-snapshots.ts';
import { readLangsRetrying } from './_locale-chain.ts';
import { isStatementTimeout } from './_rebuild.ts';
import {
  AMMO_PAGE,
  PART_NAMES_PER_READ,
  PART_TABLES,
  RANK_PARTS,
  type PartTable,
  ammoRowJson,
  loadoutClassNames,
  partRowJson,
  rankPartsFileJson,
} from './_rank-parts.ts';

/** Rows per page of names-de (two short strings a row). */
export const NAMES_PAGE = 1000;

export const LIST_PAGE = 1000;

/** Class names per detail read, and the most characters they may take in its URL (100 long item names need 7 kB). */
export const ROW_NAMES_PER_READ = 200;
export const ROW_NAMES_MAX_CHARS = 7500;

export interface GateBlock {
  status: number;
  code: string;
  message: string;
}

export interface ListPublishDeps {
  /** The class names of one page of one kind's rows in list order, `from` offset. Must not touch the payload. */
  readRowNames(buildId: string, kind: ListName, from: number, limit: number): Promise<string[]>;
  /** The rows of one kind with these class names (one nameBlocks block), selectFor shape, any order. */
  readRowsByName(buildId: string, kind: ListName, classNames: string[]): Promise<ListRow[]>;
  /**
   * One page of one kind's records for names-de, ordered by class_name (`from` offset):
   * name_localized and the raw payload->name->>de (null when absent). Unfiltered.
   */
  readNames(buildId: string, kind: ListKind, from: number, limit: number): Promise<{ class_name: string; name_localized: string | null; de: string | null }[]>;
  /**
   * rank-parts: the rows of one part table whose class_name is in `classNames`
   * (at most PART_NAMES_PER_READ), PART_SELECT shape (class_name + the whole payload), any order.
   */
  readParts(buildId: string, table: PartTable, classNames: string[]): Promise<ListRow[]>;
  /** rank-parts: one page of ALL ammunition rows, PART_SELECT shape, class_name order. */
  readAmmoParts(buildId: string, from: number, limit: number): Promise<ListRow[]>;
  /** Verbatim result of rpc codex_facet_values(p_build_id, p_kind). */
  facetValues(buildId: string, kind: string): Promise<unknown>;
  /** Fails closed while R2 usage is unknown or over budget; null = writes may go ahead. */
  gate(): Promise<GateBlock | null>;
  putJson(key: string, body: string): Promise<void>;
  readPublic(key: string): Promise<unknown>;
  /** The object read from the bucket itself (not the Worker), parsed; null on a miss. */
  readBucket(key: string): Promise<unknown>;
  listKeys(prefix: string): Promise<string[]>;
  deleteKey(key: string): Promise<void>;
  now?(): number;
  /** The pause before a read is tried again. */
  wait?(ms: number): Promise<void>;
}

export interface ListsPublishResult {
  build: string;
  gen: string | null;
  files: ListsIndex['files'];
  verified: boolean;
  index_put: boolean;
  removed_objects: number;
  /** New files whose build failed; they are not in `files` and not in the index. */
  failed: string[];
  /** A newer publish of the same build finished first; this one put no index. */
  superseded?: boolean;
  blocked?: GateBlock;
}

/**
 * The same deps, every database read tried again while Postgres cancels it on its 8 s statement timeout
 * (up to three tries, 5 s and 10 s apart). Right after a finalize the silhouettes, the locale publish and the
 * patch diff read at the same time; for 5.0.0 LIVE one cancelled read left the build without any list (#551).
 */
function retryingReads(deps: ListPublishDeps): ListPublishDeps {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const again = <A extends unknown[], T>(read: (...args: A) => Promise<T>) =>
    (...args: A) => readLangsRetrying(() => read(...args), isStatementTimeout, wait);
  return {
    ...deps,
    readRowNames: again(deps.readRowNames),
    readRowsByName: again(deps.readRowsByName),
    readNames: again(deps.readNames),
    readParts: again(deps.readParts),
    readAmmoParts: again(deps.readAmmoParts),
    facetValues: again(deps.facetValues),
  };
}

export async function publishLists(buildId: string, plainDeps: ListPublishDeps): Promise<ListsPublishResult> {
  const deps = retryingReads(plainDeps);
  const blocked = await deps.gate();
  if (blocked) {
    return { build: buildId, gen: null, files: {}, verified: false, index_put: false, removed_objects: 0, failed: [], blocked };
  }
  const gen = newGen(deps.now ? deps.now() : Date.now());
  const files: ListsIndex['files'] = {};
  const failed: string[] = [];
  let sample: { key: string; body: string } | null = null;

  // Every class name of every ship's stock loadout, noted while ship-rank passes through.
  const partNames = new Set<string>();
  const noteLoadout = (row: ListRow) => loadoutClassNames(row[`${PAYLOAD_ALIAS}defaultLoadout`], partNames);

  for (const kind of LIST_FILES) {
    const built = await buildRowFile(buildId, kind, deps, kind === 'ship-rank' ? noteLoadout : undefined);
    await deps.putJson(listsFileKey(buildId, gen, kind), built.body);
    files[kind] = { rows: built.count, bytes: built.body.length };
    // Keep one small file for the read-back comparison; never a big one.
    if (!sample && built.body.length < 200_000) sample = { key: listsFileKey(buildId, gen, kind), body: built.body };
  }

  const kinds: Record<string, unknown> = {};
  for (const kind of FACET_KINDS) kinds[kind] = await deps.facetValues(buildId, kind);
  const facetsBody = facetsFileJson(kinds);
  const facetsKey = listsFileKey(buildId, gen, 'facets');
  await deps.putJson(facetsKey, facetsBody);
  files.facets = { rows: FACET_KINDS.length, bytes: facetsBody.length };
  sample ??= { key: facetsKey, body: facetsBody };

  // The added files: one at a time, each isolated from the base publish.
  for (const name of [...EXTRA_ROW_FILES, NAMES_DE]) {
    try {
      const built = name === NAMES_DE ? await buildNamesFile(buildId, deps) : await buildRowFile(buildId, name as ListName, deps);
      await deps.putJson(listsFileKey(buildId, gen, name as FileName), built.body);
      files[name] = { rows: built.count, bytes: built.body.length };
    } catch (e) {
      failed.push(name);
      console.error(`[ingest-catalog] list file ${name} of build ${buildId} not published: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // The new generation must be readable through the public path BEFORE the index points at it.
  const back = await deps.readPublic(sample.key);
  const verified = !!back && JSON.stringify(back) === sample.body;
  if (!verified) return { build: buildId, gen, files, verified: false, index_put: false, removed_objects: 0, failed };

  const idxKey = listsIndexKey(buildId);
  // A publish that started later but finished first owns the index: its GC deleted this
  // (older) generation, so an index written now would name files that are gone.
  const current = await deps.readBucket(idxKey);
  if (isListsIndex(current, buildId) && genOrder(current.gen) > genOrder(gen)) {
    return { build: buildId, gen, files, verified, index_put: false, removed_objects: 0, failed, superseded: true };
  }
  await deps.putJson(idxKey, indexJson(buildId, gen, files));

  // GC only on the bucket's own word about which generation is live.
  const live = await deps.readBucket(idxKey);
  if (!isListsIndex(live, buildId)) return { build: buildId, gen, files, verified, index_put: true, removed_objects: 0, failed };
  const dir = listsDir(buildId);
  const mine = genOrder(gen);
  const stale = (await deps.listKeys(dir)).filter((k) => {
    if (k === idxKey) return false;
    const g = k.slice(dir.length).split('/', 1)[0];
    return GEN_RE.test(g) && g !== live.gen && genOrder(g) < mine;
  });
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, stale.length) }, async () => {
    while (next < stale.length) await deps.deleteKey(stale[next++]);
  }));

  // rank-parts last, into a publish that is already complete and live.
  if (live.gen === gen) await addRankParts(buildId, gen, partNames, files, failed, deps);
  return { build: buildId, gen, files, verified, index_put: true, removed_objects: stale.length, failed };
}

/**
 * Builds rank-parts.json, puts it and puts the index again with its entry. It reads
 * the whole payload of every part of the fleet's stock loadouts (about 26 MB through
 * this function for LIVE 4.10.3), far more than any other file: a worker killed here
 * (CPU time, memory) leaves the publish above as it is, only without this file.
 * The index is rewritten only while the bucket's index still names this generation.
 */
async function addRankParts(
  buildId: string,
  gen: string,
  names: ReadonlySet<string>,
  files: ListsIndex['files'],
  failed: string[],
  deps: ListPublishDeps,
): Promise<void> {
  try {
    const built = await buildRankParts(buildId, names, deps);
    await deps.putJson(listsFileKey(buildId, gen, RANK_PARTS), built.body);
    const idxKey = listsIndexKey(buildId);
    const now = await deps.readBucket(idxKey);
    if (!isListsIndex(now, buildId) || now.gen !== gen) throw new Error('the index no longer names this generation');
    files[RANK_PARTS] = { rows: built.count, bytes: built.body.length };
    await deps.putJson(idxKey, indexJson(buildId, gen, files));
  } catch (e) {
    delete files[RANK_PARTS];
    failed.push(RANK_PARTS);
    console.error(`[ingest-catalog] list file ${RANK_PARTS} of build ${buildId} not published: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Time order of a generation (base-36 milliseconds). */
function genOrder(gen: string): number {
  return Number.parseInt(gen, 36);
}

/** Splits class names into blocks one `in (...)` read can carry in its URL. */
export function nameBlocks(names: readonly string[]): string[][] {
  const out: string[][] = [];
  let chars = Infinity;
  for (const name of names) {
    const len = encodeURIComponent(name).length + 3; // + the encoded comma
    if (chars + len > ROW_NAMES_MAX_CHARS || out[out.length - 1].length >= ROW_NAMES_PER_READ) {
      out.push([]);
      chars = 0;
    }
    out[out.length - 1].push(name);
    chars += len;
  }
  return out;
}

/**
 * The rows of one page's names, in the order of the names. Sorting and paging with the payload in the select
 * makes Postgres open the payload of EVERY row of the build for every page (LIVE 5.0.0: 2.7 s for the
 * components, 8.6 s for the items); by name it opens only those it returns.
 */
async function rowsOfPage(buildId: string, kind: ListName, names: string[], deps: ListPublishDeps): Promise<ListRow[]> {
  const byName = new Map<string, ListRow>();
  for (const block of nameBlocks(names)) {
    for (const r of await deps.readRowsByName(buildId, kind, block)) byName.set(r['class_name'] as string, r);
  }
  return names.map((name) => {
    const row = byName.get(name);
    // A row gone between the two reads: the build is being deleted. Never publish a list with a hole.
    if (!row) throw new Error(`${kind} ${name} is gone from the build`);
    return row;
  });
}

/** Reads one row file's pages and builds its body; the rows live only inside this call. */
async function buildRowFile(
  buildId: string,
  kind: ListName,
  deps: ListPublishDeps,
  onRow?: (row: ListRow) => void,
): Promise<{ body: string; count: number }> {
  const pageSize = RANK_PAGED.includes(kind) ? RANK_PAGE : LIST_PAGE;
  const rows: unknown[][] = [];
  for (let from = 0;; from += pageSize) {
    const names = await deps.readRowNames(buildId, kind, from, pageSize);
    for (const r of await rowsOfPage(buildId, kind, names, deps)) {
      onRow?.(r);
      rows.push(rowToArray(kind, r));
    }
    if (names.length < pageSize) break;
  }
  return { body: kindFileJson(kind, rows), count: rows.length };
}

/**
 * rank-parts: the part tables in lookup order, each asked only for the names no
 * earlier table held (the first table that owns a class name wins), then all
 * ammunition. Each row is kept as its JSON text, never as an object: a page of
 * full payloads is several hundred kB, its kept slices a fraction of that.
 */
async function buildRankParts(buildId: string, names: ReadonlySet<string>, deps: ListPublishDeps): Promise<{ body: string; count: number }> {
  const rows: string[] = [];
  let left = [...names].sort();
  for (const table of PART_TABLES) {
    const found = new Set<string>();
    for (let i = 0; i < left.length; i += PART_NAMES_PER_READ) {
      for (const r of await deps.readParts(buildId, table, left.slice(i, i + PART_NAMES_PER_READ))) {
        const name = r['class_name'] as string;
        if (found.has(name)) continue;
        found.add(name);
        rows.push(partRowJson(table, r));
      }
    }
    left = left.filter((n) => !found.has(n));
  }
  const ammo: string[] = [];
  for (let from = 0;; from += AMMO_PAGE) {
    const page = await deps.readAmmoParts(buildId, from, AMMO_PAGE);
    for (const r of page) ammo.push(ammoRowJson(r));
    if (page.length < AMMO_PAGE) break;
  }
  return { body: rankPartsFileJson(rows, left, ammo), count: rows.length };
}

/** names-de: one kind at a time (pages of NAMES_PAGE, class_name order), only records with a searchable German name. */
async function buildNamesFile(buildId: string, deps: ListPublishDeps): Promise<{ body: string; count: number }> {
  const kinds: Record<string, [string, string][]> = {};
  let count = 0;
  for (const kind of LIST_KINDS) {
    const list: [string, string][] = [];
    for (let from = 0;; from += NAMES_PAGE) {
      const page = await deps.readNames(buildId, kind, from, NAMES_PAGE);
      for (const r of page) {
        const de = germanNameOf(r.name_localized, r.de);
        if (de !== null) list.push([r.class_name, de]);
      }
      if (page.length < NAMES_PAGE) break;
    }
    kinds[kind] = list;
    count += list.length;
  }
  return { body: namesDeFileJson(kinds), count };
}
