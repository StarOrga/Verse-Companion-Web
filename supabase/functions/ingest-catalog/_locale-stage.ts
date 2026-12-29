// Moves one finished language of a RUNNING upload from codex_locale_strings to R2
// (feedback #550). All languages used to wait in the table until finalize, ~83 MB
// of a 500 MB database.
//
// A client finds a language only through its index.json, so staging writes none:
//   stage    (op locale_stage, per language)  shards + staged.json, rows deleted
//   promote  (finalize, before the switch)    staged.json -> index.json
//   settle   (publish chain after finalize)   drops rows a resumed run replayed
// The public Worker serves no `staged.json`, the shards carry a generation no index
// names, and the build id itself is hidden from clients until the switch.
//
// `staged.json` is written only for a language whose row count equals what the
// uploader says it sent, after every shard is in the bucket, and before any row goes.
// So: no staged.json = the rows are untouched and publish after finalize as before;
// staged.json = R2 holds the whole language and leftover rows are at most a replayed
// chunk. Such rows must never be published over it (settleStaged).
//
// Nothing here deletes another generation: a request the uploader gave up on may
// still be running beside its retry. Orphans go with the build (locale_gc).

import type { PublishDeps, PublishResult } from './_locale-publish.ts';
import {
  buildShards,
  indexKey,
  isLocaleIndex,
  LANG_RE,
  LOCALE_ROOT,
  localeDir,
  newGen,
  shardKey,
} from './_locale-shards.ts';
import type { LocaleIndex } from './_locale-shards.ts';

export interface StageDeps extends PublishDeps {
  /** An object straight from the bucket, parsed. Throws on any failure. */
  readBucket(key: string): Promise<unknown>;
  /** True while the build exists and is not finalized. */
  isStaging(buildId: string): Promise<boolean>;
}

export interface StagedMarker {
  v: 1;
  index: LocaleIndex;
  shards: string[];
}

export type StageResult =
  | { staged: true; count: number; deleted: number }
  | { staged: false; reason: 'not_staging' | 'incomplete' | 'not_verified' };

const PUT_CONCURRENCY = 8;
const MARKER = 'staged.json';

export function stagedKey(buildId: string, lang: string): string {
  return `${localeDir(buildId, lang)}${MARKER}`;
}

function langsIn(keys: readonly string[], buildId: string): string[] {
  const head = `${LOCALE_ROOT}/${buildId}/`;
  return keys
    .filter((k) => k.startsWith(head) && k.endsWith(`/${MARKER}`))
    .map((k) => k.slice(head.length, -MARKER.length - 1))
    .filter((l) => LANG_RE.test(l));
}

/** The languages of a build that were staged during its upload. */
export async function stagedLangs(deps: StageDeps, buildId: string): Promise<string[]> {
  return langsIn(await deps.listKeys(`${LOCALE_ROOT}/${buildId}/`), buildId);
}

/** The marker of one language; null = not staged. Throws when it is unreadable or names a missing shard. */
async function readMarker(deps: StageDeps, buildId: string, lang: string): Promise<StagedMarker | null> {
  const keys = new Set(await deps.listKeys(localeDir(buildId, lang)));
  const key = stagedKey(buildId, lang);
  if (!keys.has(key)) return null;
  const m = (await deps.readBucket(key)) as StagedMarker | null;
  if (m?.v !== 1 || !isLocaleIndex(m.index, buildId, lang) || !Array.isArray(m.shards) || m.shards.length === 0) {
    throw new Error(`${lang}: staged.json is malformed`);
  }
  const missing = m.shards.filter((s) => !keys.has(shardKey(buildId, lang, m.index.gen, s)));
  if (missing.length) throw new Error(`${lang}: ${missing.length} staged shards are missing`);
  return m;
}

/** Stage one language the uploader has sent completely: `expected` rows. */
export async function stageLocale(
  deps: StageDeps,
  buildId: string,
  lang: string,
  expected: number,
): Promise<StageResult> {
  if (!(await deps.isStaging(buildId))) return { staged: false, reason: 'not_staging' };
  const entries = await deps.exportLang(buildId, lang);
  const count = Object.keys(entries).length;

  if (count !== expected) {
    // A repeated call after the rows went, or a replayed chunk of a staged language.
    const earlier = await readMarker(deps, buildId, lang);
    if (earlier?.index.count !== expected) return { staged: false, reason: 'incomplete' };
  } else {
    const gen = newGen(deps.now ? deps.now() : Date.now());
    const { index, shards } = buildShards(buildId, lang, gen, entries);
    const names = [...shards.keys()];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(PUT_CONCURRENCY, names.length) }, async () => {
      while (next < names.length) {
        const name = names[next++];
        await deps.putJson(shardKey(buildId, lang, gen, name), JSON.stringify(shards.get(name)));
      }
    }));
    // The way clients will read it: one shard through the public Worker.
    const sample = await deps.readPublic(shardKey(buildId, lang, gen, names[0]));
    if (!sample || JSON.stringify(sample) !== JSON.stringify(shards.get(names[0]))) {
      return { staged: false, reason: 'not_verified' };
    }
    const marker: StagedMarker = { v: 1, index, shards: names };
    await deps.putJson(stagedKey(buildId, lang), JSON.stringify(marker));
    // Read back with every shard it names; a parallel retry's marker is as complete as this one.
    if ((await readMarker(deps, buildId, lang))?.index.count !== expected) return { staged: false, reason: 'not_verified' };
  }

  // Finalized meanwhile (this request outlived its caller): the publish chain owns the rows now.
  if (!(await deps.isStaging(buildId))) return { staged: false, reason: 'not_staging' };
  return { staged: true, count: expected, deleted: await deps.deleteRows(buildId, lang) };
}

/** Make one staged language readable. Repeatable. */
async function promote(deps: StageDeps, buildId: string, lang: string): Promise<StagedMarker | null> {
  const marker = await readMarker(deps, buildId, lang);
  if (!marker) return null;
  const key = indexKey(buildId, lang);
  const names = (v: unknown) => isLocaleIndex(v, buildId, lang) && v.gen === marker.index.gen;
  const keys = await deps.listKeys(key);
  if (keys.includes(key) && names(await deps.readBucket(key))) return marker;
  await deps.putJson(key, JSON.stringify(marker.index));
  // From the bucket: the Worker may answer an older index for its cache time, and that one's shards still exist.
  if (!names(await deps.readBucket(key))) throw new Error(`${lang}: the index was not stored`);
  return marker;
}

/** Before the switch: publish the index of every staged language. Throws when one cannot be. */
export async function promoteStaged(deps: StageDeps, buildId: string): Promise<string[]> {
  const langs = await stagedLangs(deps, buildId);
  await Promise.all(langs.map((lang) => promote(deps, buildId, lang)));
  return langs;
}

/** The publish of a staged language: it is in R2 already, only replayed rows go. null = not staged. */
export async function settleStaged(deps: StageDeps, buildId: string, lang: string): Promise<PublishResult | null> {
  const marker = await promote(deps, buildId, lang);
  if (!marker) return null;
  return {
    lang,
    count: marker.index.count,
    shards: marker.shards.length,
    bytes: 0,
    gen: marker.index.gen,
    verified: true,
    deleted: await deps.deleteRows(buildId, lang),
    removed_objects: 0,
  };
}
