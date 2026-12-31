// supabase/functions/ingest-catalog
// ---------------------------------------------------------------
// Batched ingest of the extracted Codex catalog (ships / weapons /
// components / items / ammunition / manufacturers / blueprints + item-ports +
// blueprint ingredients + localized strings) into the codex_* tables. The
// extractor emits ~25k typed entities + ~115k generic records; that is far more
// than one edge-function body can hold, so this function is BATCHED and STATEFUL
// around a codex_builds row:
//
//   POST { op: "init",             build: {...} }                      -> { build_id }
//        (always a NEW staging row, never a write into the live build; a
//         resumed run passes its stored build_id instead of calling init;
//         migration 20261114120000, _rebuild.ts)
//   POST { op: "upsert",           build_id, table, rows: [...] }      -> { upserted }
//   POST { op: "ports",            build_id, rows: [...] }             -> { inserted, degraded? }
//        (rows may carry hardpoint coordinates: helper_name/position/rotation)
//   POST { op: "clear_ports",      build_id }                          -> { ok }
//   POST { op: "ingredients",      build_id, rows: [...] }             -> { inserted }
//   POST { op: "clear_ingredients",build_id }                          -> { ok }
//   POST { op: "strings",          build_id, rows: [...] }             -> { upserted }
//   POST { op: "locale_strings",   build_id, rows: [...] }             -> { upserted }
//   POST { op: "locale_stage",     build_id, lang, rows }              -> { staged, reason? }
//        (every row of this language is sent, `rows` of them: write its shards to
//         R2 and delete the rows, without an index, so nobody can read it before
//         finalize publishes it. Optional: a language never staged is published
//         after finalize as before. _locale-stage.ts)
//   POST { op: "silhouettes",      build_id, rows: [...] }             -> { upserted }
//        (rows: {kind, class_name, view_box, path, bbox, anchors, unresolved,
//         meta, generated_at} — Holotable outline contract, see wave0-research
//         §C1. Pinned column set like PORT_COLUMNS.)
//   POST { op: "clear_silhouettes",build_id }                          -> { ok }
//   POST { op: "silhouette_skips", build_id, rows: [...] }             -> { stored }
//        (rows: {kind, className, reason, detail} — why an entity got no
//         silhouette (#842: no_mesh | convert_failed | empty). Replaces the
//         build's list; an empty list clears it. Read by silhouette_coverage().)
//        (mirror of clear_ports; uploaders with `carry` use `prune` instead)
//   POST { op: "missions",         build_id, rows: [...] }             -> { upserted }
//        (rows: the extractor's missions/<class>.json bodies; mapped to the
//         pinned codex_missions columns by _missions.ts, upserted on
//         (build_id, class_name) so a resumed run is idempotent)
//   POST { op: "clear_locations",  build_id }                          -> { ok }
//   POST { op: "locations",        build_id, rows: [...] }             -> { upserted }
//        (rows: the extractor's locations/<id>.json bodies — codex_locations
//         columns, pinned by _locations.ts, upserted on (build_id, id). The
//         uploader clears the build's rows first on a fresh phase, so a
//         re-ingest of the same build replaces its rows and never duplicates.)
//   POST { op: "carry",            build_id, table, rows: [{k, h}], set? } -> { kept, copied, missing: [i] }
//        (per-object incremental upload, migration 20261102000000: rows whose
//         content hash h is already in this build are kept, rows found with h
//         in an earlier build are copied server-side, `missing` lists the row
//         indexes the caller must send in full. `set` re-stamps the build
//         stamp of a copy, e.g. {"payload.source": {...}}. Without the
//         migration: { degraded: 'no_carry' } -> the caller sends full rows.)
//   POST { op: "prune",            build_id, table, keys: [[...]] }    -> { deleted }
//        (deletes the build's rows whose key is not listed; silhouettes only)
//   POST { op: "constellation",    build_id, candidates: [...] }       -> { patch_line, class_name, kind }
//        (candidates: {class_name, kind:'ship'|'ground', points:[[x,y]×7]} —
//         the Verse-hub stars the uploader precomputed per ship silhouette;
//         the patch's newest vehicle is written into verse_constellations;
//         locked per patch line — a later build of the same patch keeps the
//         first pick and answers { locked: true } with the stored row)
//   POST { op: "preview",          build_number, name, content_base64 } -> { path }
//   POST { op: "finalize",         build_id, entity_counts? }          -> { ok, current, locale_publish }
//        (a re-upload first copies every table the run skipped from the build
//         it replaces, plus its R2 strings when none were sent, then switches
//         atomically: -> { replaces, cloned, locale_copy }. An incomplete build
//         is refused with 409 codex_build_incomplete and the live one stays; a
//         failed string copy answers 503 locale_copy_failed (retry finalize).)
//        (then, after the response: publishes the build's locale strings to R2,
//         one language per request (_locale-chain.ts, detach: true),
//         and deletes the rows once the public Worker serves them — see below)
//   POST { op: "locale_publish",   build_id, lang?, delete_source? }   -> { ok, results }
//        (service role or the gates below; one language per call keeps it short)
//   POST { op: "lists_publish",     build_id, detach? }                 -> { ok, result }  (codex-lists/ files)
//        (detach:true, service role only: -> 202 { ok, started } at once, the publish
//         runs after the response and only logs - how finalize starts it, _self-call.ts)
//   POST { op: "silhouettes_publish", build_id, gen?, cursor?, chain? } -> { ok, result }
//        (codex-silhouettes/ shards, ONE small step per call: no gen = plan, a
//         cursor = that slice, "commit" = index + collection. Repeat with the
//         answer's gen and next until next is null; chain:true makes the function
//         call itself for the next step - _silhouette-publish.ts.)
//   POST { op: "locale_gc",        dry_run? (default true) }           -> { ok, ...GcResult }
//        (SERVICE ROLE ONLY. Deletes codex-locale/<build>/ prefixes in R2 whose
//         build id is no longer in codex_builds, i.e. pruned builds. Send
//         dry_run:false to delete. See _locale-gc.ts for the safety rules.)
//
// ALL languages are staged and published (translation pipeline, docs/translation/);
// after a VERIFIED publish enabled translation opens jobs (_translation-enqueue.ts).
//
// LOCALIZATION STRINGS live in R2 since 2026-10-03 (storage plan): the
// `locale_strings` rows are only the staging area of a running ingest. See
// _locale-shards.ts for the layout and _locale-publish.ts for the order of steps.
//
// Each `upsert` carries one batch (recommend <= 500 rows) for ONE table; the
// caller loops over kinds and chunks. Writes use the service-role key (RLS is
// service-role-write only), so this function — not the client — owns writes.
//
// AUTH — two accepted gates:
//   (a) Production: Authorization: Bearer <jwt> of a collaborator/admin user
//       + X-SC-Release-Token: <uuid> of a current desktop_releases row.
//       (Mirrors ingest-bundle.)
//   (b) Seed:       X-SC-Seed-Token: <token> matching a row in
//       public.codex_seed_tokens (used by supabase/scripts/seed-codex via the
//       edge function so the local machine never needs the service-role key).
//   (c) Operator: Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY> AND
//       apikey: <the same key> (the sb_secret_ key; without apikey the gateway
//       answers "Invalid API key", the legacy service_role JWT gets 401) —
//       scripts/codex-locale-to-r2.mjs, locale_gc (deep-knowledge/storage.md).
//
// Response codes: 200 ok; 400 invalid_body; 401 unauthorized; 403 forbidden;
//   500 ingest_failed; 503 ingest_timeout (Postgres cancelled the statement —
//   the caller should halve the batch and retry, see catalog-bridge.ts; reported
//   to PostHog as server:ingest_timeout, not as an $exception).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { bucketBytes, deleteObject, getObject, listObjects, putObject, r2FromEnv, readUsage } from '../ingest-skins/_r2.ts';
import { usageGate } from '../ingest-skins/_r2-usage.ts';
import { BUILD_ID_RE, LANG_RE } from './_locale-shards.ts';
import { publishLocale } from './_locale-publish.ts';
import { type ListPublishDeps, publishLists } from './_list-publish.ts';
import { LIST_FILTERS, LIST_TABLES, LISTS_ROOT, selectFor } from './_list-snapshots.ts';
import { GEN_RE as SILHOUETTE_GEN_RE, SILHOUETTE_SELECT, SILHOUETTE_TABLES, SILHOUETTES_ROOT } from './_silhouette-shards.ts';
import { type SilhouettePublishDeps, type StepResult, parseCursor, publishSilhouetteStep } from './_silhouette-publish.ts';
import { PART_SELECT } from './_rank-parts.ts';
import { WORKER_ID, callOwnOp } from './_self-call.ts';
import { orderLangs, parseLocaleChain, readLangsRetrying } from './_locale-chain.ts';
import type { LocaleChainBody, LocaleStepResult } from './_locale-chain.ts';
import { enqueueTranslationJobs } from './_translation-enqueue.ts';
import { promoteStaged, settleStaged, stagedLangs, stageLocale } from './_locale-stage.ts';
import type { StageDeps } from './_locale-stage.ts';
import { gcLocalePrefixes } from './_locale-gc.ts';
import {
  type ConstellationRow,
  type ConstellationStore,
  earliestByClass,
  lockConstellation,
  patchLineOf,
  pickNewest,
  sanitizeCandidates,
  candidateRowChunks,
  isMissingServerRule,
} from './_constellation.ts';
import { nullUndefinedPlaceholders } from './_placeholders.ts';
import { isCarryUnavailable, isRpcMissing, parseCarry, parsePrune } from './_carry.ts';
import { sanitizeSilhouetteRow } from './_silhouette-row.ts';
import { writePorts } from './_port-row.ts';
import { parseSkips } from './_silhouette-skips.ts';
import { MAX_MISSION_ROWS, parseMissions } from './_missions.ts';
import { MAX_LOCATION_ROWS, parseLocations } from './_locations.ts';
import type { PublishDeps, PublishResult } from './_locale-publish.ts';
import { CLEAR_OP_TABLES, isLegacyNatkeyConflict, isRebuildUnavailable, isStatementTimeout, prepareRebuild, refusedSwitchStatus } from './_rebuild.ts';
import type { RebuildPlan } from './_rebuild.ts';
import { copyBuildLocales } from './_locale-copy.ts';
import { INGEST_TIMEOUT_EVENT, captureServerException, reportAs, withPosthog } from '../_shared/posthog.ts';
import { safeEqual } from '../_shared/safe-equal.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-sc-release-token, x-sc-seed-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...CORS },
  });
}

const CATALOG_TABLES = new Set([
  'codex_manufacturers', 'codex_ships', 'codex_weapons',
  'codex_components', 'codex_items', 'codex_ammunition',
  'codex_blueprints',
]);
const NAT_CONFLICT = 'channel,patch_version,build_number,class_name';

// ── silhouettes (Holotable outline contract, wave0-research §C1) ──────────────
// Same pinned-column discipline as PORT_COLUMNS (_port-row.ts): an uploader field that has no
// matching DB column is dropped, not blindly forwarded.
// (column list + sanitizer: _silhouette-row.ts, includes the optional `edges`)
const SILHOUETTE_CONFLICT = 'channel,patch_version,build_number,kind,class_name';

// ── catalog writes (payloads stored once, migration 20261102100000) ──────────
// The codex_* names are views over <name>_rows + codex_payloads since that
// migration, so rows go through codex_upsert_rows(), which stores each payload
// once. A project without the migration still takes the plain table upsert.
async function writeRows(
  admin: Admin,
  table: string,
  rows: unknown[],
  onConflict: string,
): Promise<number> {
  const { data, error } = await admin.rpc('codex_upsert_rows', { p_table: table, p_rows: rows });
  if (!error) return Number(data ?? 0);
  if (!isRpcMissing(error, 'codex_upsert_rows')) throw error;
  const legacy = await admin.from(table).upsert(rows, { onConflict });
  if (legacy.error) throw legacy.error;
  return rows.length;
}

// ── localization strings → R2 ────────────────────────────────────────────────
type R2 = NonNullable<ReturnType<typeof r2FromEnv>>;
// No generated Database types here: an any-schema client keeps rows usable instead of `never`.
// deno-lint-ignore no-explicit-any
type Admin = SupabaseClient<any, 'public', any>;
/** Rows per export/delete RPC — ~1-2 s each, measured 2026-10-03. */
const LOCALE_PAGE = 20_000;

/** Public read path the publish verifies against (cloudflare/assets-worker). */
function assetsPublicBase(): string {
  return (Deno.env.get('ASSETS_PUBLIC_URL') ?? 'https://sc-assets.sc-assets-worker.workers.dev').replace(/\/+$/, '');
}

/**
 * A publish step that broke after `finalize` was answered: nobody waits for it, so the log line alone was
 * never seen. service-health files the board item when files of the live build are missing.
 */
function publishFailed(message: string): Promise<void> {
  console.error(`ingest-catalog: ${message}`);
  const err = new Error(message);
  err.name = 'PublishError'; // its own PostHog issue, apart from the request errors
  return captureServerException('ingest-catalog', err);
}

/** Run `p` after the response is flushed (fallback: just let it run). */
function afterResponse(p: Promise<unknown>): void {
  (globalThis as { EdgeRuntime?: { waitUntil(promise: Promise<unknown>): void } }).EdgeRuntime?.waitUntil?.(p);
}

/**
 * The same cost kill-switch ingest-skins applies before signing (storage.md
 * § R2 cost guard): fail closed while usage is unknown, refuse near the free
 * tier or past the bucket quota. null = writes may go ahead.
 */
async function r2WriteBlocked(r2: R2): Promise<{ status: number; code: string; message: string } | null> {
  const { reading, error } = await readUsage(r2);
  const gate = usageGate(reading, error, Date.now());
  if (gate.kind === 'unknown') return { status: 503, code: 'r2_usage_unknown', message: gate.reason };
  if (gate.kind === 'over') return { status: 507, code: 'r2_free_tier_guard', message: `R2 usage near the free tier: ${gate.over}` };
  const used = await bucketBytes(r2);
  if (used >= r2.quotaBytes) {
    return { status: 507, code: 'storage_quota_exceeded', message: `R2 holds ${used} of ${r2.quotaBytes} bytes` };
  }
  return null;
}

function publishDeps(admin: Admin, r2: R2): PublishDeps {
  const base = assetsPublicBase();
  return {
    async exportLang(buildId, lang) {
      // Keyset pages: the authenticator's 8 s statement_timeout covers each RPC.
      const out: Record<string, string> = {};
      let after: string | null = null;
      for (;;) {
        const { data, error }: { data: unknown; error: unknown } = await admin.rpc('codex_locale_export', {
          p_build_id: buildId, p_lang: lang, p_after: after, p_limit: LOCALE_PAGE,
        });
        if (error) throw error;
        const page: { entries: Record<string, string>; last_key: string | null; n: number } | undefined =
          ((data ?? []) as { entries: Record<string, string>; last_key: string | null; n: number }[])[0];
        if (!page || !page.n) return out;
        Object.assign(out, page.entries);
        if (page.n < LOCALE_PAGE || !page.last_key) return out;
        after = page.last_key;
      }
    },
    putJson: (key, body) => putObject(r2, key, body, 'application/json'),
    async readPublic(key) {
      try {
        // The query string only defeats intermediate caches; the Worker keys on the path.
        const res = await fetch(`${base}/${key}?verify=${Date.now()}`, { signal: AbortSignal.timeout(15_000) });
        return res.ok ? await res.json() : null;
      } catch {
        return null;
      }
    },
    listKeys: async (prefix) => (await listObjects(r2, prefix)).map((o) => o.key),
    deleteKey: (key) => deleteObject(r2, key),
    async deleteRows(buildId, lang) {
      let total = 0;
      for (;;) {
        const { data, error } = await admin.rpc('codex_locale_delete', {
          p_build_id: buildId, p_lang: lang, p_limit: LOCALE_PAGE,
        });
        if (error) throw error;
        const n = Number(data ?? 0);
        total += n;
        if (n < LOCALE_PAGE) return total;
      }
    },
  };
}

/** Deps of the per-language staging (_locale-stage.ts). A failed read throws: it must never look like "not staged". */
function stageDeps(admin: Admin, r2: R2): StageDeps {
  return {
    ...publishDeps(admin, r2),
    readBucket: async (key) => JSON.parse(new TextDecoder().decode(await getObject(r2, key, 1_000_000))),
    async isStaging(buildId) {
      const { data, error } = await admin.from('codex_builds').select('finalized_at').eq('id', buildId).maybeSingle();
      if (error) throw error;
      return !!data && (data as { finalized_at: string | null }).finalized_at === null;
    },
  };
}

/** Deps of the catalog-list publish (_list-publish.ts): reads the tables, writes R2. */
function listPublishDeps(admin: Admin, r2: R2): ListPublishDeps {
  const base = publishDeps(admin, r2);
  return {
    async readRowNames(buildId, kind, from, limit) {
      // The database's list order (codex.service.ts): name asc, nulls last, then class_name.
      // weapon-rank / component-rank stop at name + is_variant; the client's third filter
      // (name_localized not like '!*', getItemRankCohort) is applied on the file by the client.
      // Names only: the payload in this select would be opened for every row of the build (rowsOfPage).
      let q = admin.from(LIST_TABLES[kind]).select('class_name').eq('build_id', buildId);
      const filter = LIST_FILTERS[kind];
      for (const [col, val] of Object.entries(filter?.eq ?? {})) q = q.eq(col, val);
      for (const col of filter?.notNull ?? []) q = q.not(col, 'is', null);
      const { data, error } = await q
        .order('name_localized', { ascending: true, nullsFirst: false })
        .order('class_name', { ascending: true })
        .range(from, from + limit - 1);
      if (error) throw error;
      return ((data ?? []) as { class_name: string }[]).map((r) => r.class_name);
    },
    async readRowsByName(buildId, kind, classNames) {
      const { data, error } = await admin
        .from(LIST_TABLES[kind])
        .select(selectFor(kind))
        .eq('build_id', buildId)
        .in('class_name', classNames);
      if (error) throw error;
      return (data ?? []) as unknown as Record<string, unknown>[];
    },
    async readNames(buildId, kind, from, limit) {
      // German name = payload->name->>de (codex_search_text); ammunition has none and yields nulls.
      const { data, error } = await admin
        .from(LIST_TABLES[kind])
        .select('class_name, name_localized, de:payload->name->>de')
        .eq('build_id', buildId)
        .order('class_name', { ascending: true })
        .range(from, from + limit - 1);
      if (error) throw error;
      return (data ?? []) as unknown as { class_name: string; name_localized: string | null; de: string | null }[];
    },
    async readParts(buildId, table, classNames) {
      // The client's own cohort read (getEntityPayloads); _rank-parts.ts slices the payloads.
      const { data, error } = await admin
        .from(LIST_TABLES[table])
        .select(PART_SELECT)
        .eq('build_id', buildId)
        .in('class_name', classNames);
      if (error) throw error;
      return (data ?? []) as unknown as Record<string, unknown>[];
    },
    async readAmmoParts(buildId, from, limit) {
      const { data, error } = await admin
        .from(LIST_TABLES.ammunition)
        .select(PART_SELECT)
        .eq('build_id', buildId)
        .order('class_name', { ascending: true })
        .range(from, from + limit - 1);
      if (error) throw error;
      return (data ?? []) as unknown as Record<string, unknown>[];
    },
    async facetValues(buildId, kind) {
      const { data, error } = await admin.rpc('codex_facet_values', { p_build_id: buildId, p_kind: kind });
      if (error) throw error;
      return data;
    },
    gate: () => r2WriteBlocked(r2),
    async readBucket(key) {
      try {
        return JSON.parse(new TextDecoder().decode(await getObject(r2, key, 1_000_000)));
      } catch {
        return null;
      }
    },
    putJson: base.putJson,
    readPublic: base.readPublic,
    listKeys: base.listKeys,
    deleteKey: base.deleteKey,
  };
}

/** Deps of the silhouette publish (_silhouette-publish.ts): names and rows from the tables, files to R2. */
function silhouettePublishDeps(admin: Admin, r2: R2): SilhouettePublishDeps {
  const base = publishDeps(admin, r2);
  const names = (rows: unknown) => ((rows ?? []) as { class_name: string }[]).map((r) => r.class_name);
  return {
    gate: () => r2WriteBlocked(r2),
    async readSilhouetteNames(buildId, kind, from, limit) {
      const { data, error } = await admin
        .from('codex_silhouettes')
        .select('class_name')
        .eq('build_id', buildId)
        .eq('kind', kind)
        .order('class_name', { ascending: true })
        .range(from, from + limit - 1);
      if (error) throw error;
      return names(data);
    },
    async readCatalogNames(buildId, kind, from, limit) {
      // The database's list order (codex.service.ts), the order of codex-lists/<kind>.json.
      const { data, error } = await admin
        .from(SILHOUETTE_TABLES[kind])
        .select('class_name')
        .eq('build_id', buildId)
        .order('name_localized', { ascending: true, nullsFirst: false })
        .order('class_name', { ascending: true })
        .range(from, from + limit - 1);
      if (error) throw error;
      return names(data);
    },
    async readRows(buildId, kind, classNames) {
      const { data, error } = await admin
        .from('codex_silhouettes')
        .select(SILHOUETTE_SELECT)
        .eq('build_id', buildId)
        .eq('kind', kind)
        .in('class_name', classNames);
      if (error) throw error;
      return (data ?? []) as unknown as Record<string, unknown>[];
    },
    async readBucket(key) {
      try {
        return JSON.parse(new TextDecoder().decode(await getObject(r2, key, 4_000_000)));
      } catch {
        return null;
      }
    },
    putJson: base.putJson,
    readPublic: base.readPublic,
    listKeys: base.listKeys,
    deleteKey: base.deleteKey,
  };
}

/** A chained silhouette publish stops after this many calls (a build needs about 35). */
const SILHOUETTE_CHAIN_MAX_HOPS = 400;

/**
 * The next step of a chained silhouette publish as a request of its own
 * (_self-call.ts), so no worker carries more than one step's CPU. A failure only
 * ends the chain - no index is written and clients keep reading the table.
 */
async function callSilhouetteStep(supabaseUrl: string, serviceKey: string, body: Record<string, unknown>): Promise<void> {
  // A step may run twice (slices are repeatable, two plans end in one index: commit), so a lost answer is retried.
  const ok = await callOwnOp(supabaseUrl, serviceKey, { ...body, op: 'silhouettes_publish', chain: true }, { retryThrown: true });
  if (!ok) await publishFailed(`silhouette publish ${String(body.build_id)} broken at hop ${String(body.hop)}`);
}

/**
 * The catalog lists of a build as a request of its own (_self-call.ts): `detach`
 * makes that request answer at once and publish on its own worker, so this one
 * neither pays the publish's CPU nor waits its ~70 s. A request that threw is not
 * sent again: it may have arrived, and two publishes of one build at once can leave
 * the index naming a generation the other one collected. A failure only leaves the
 * tables as the source; `lists_publish` redoes it.
 */
async function callListsPublish(supabaseUrl: string, serviceKey: string, buildId: string): Promise<void> {
  const ok = await callOwnOp(supabaseUrl, serviceKey, { op: 'lists_publish', build_id: buildId, detach: true }, { retryThrown: false });
  if (!ok) await publishFailed(`lists publish ${buildId} could not be started; run lists_publish for the build`);
}

/**
 * The next step of the locale publish chain (_locale-chain.ts) as a request of its
 * own. Not sent again after a throw: it may have arrived, and two publishes of one
 * language at once can leave the index naming a generation the other one collected.
 * A broken chain leaves the remaining languages in the staging rows; the clients
 * keep reading them and `locale_publish` redoes it.
 */
async function callLocaleStep(supabaseUrl: string, serviceKey: string, body: LocaleChainBody): Promise<void> {
  const ok = await callOwnOp(supabaseUrl, serviceKey, { ...body, op: 'locale_publish', detach: true }, { retryThrown: false });
  if (!ok) {
    await publishFailed(`locale publish chain ${body.build_id} broken before ${JSON.stringify(body.langs)}; run locale_publish for the build`);
  }
}

/** One step of the locale publish chain: publish one language, hand the rest on, open the jobs after the last. */
async function localeChainStep(
  admin: Admin, r2: R2, supabaseUrl: string, serviceKey: string, step: LocaleChainBody,
): Promise<void> {
  const buildId = step.build_id;
  try {
    let list = step.langs;
    if (!list) {
      const data = await readLangsRetrying(async () => {
        const { data, error } = await admin.rpc('codex_locale_langs', { p_build_id: buildId });
        if (error) throw error;
        return data;
      }, isStatementTimeout, (ms) => new Promise((r) => setTimeout(r, ms)));
      // Languages staged during the upload have no rows left (or only replayed ones).
      const staged = await stagedLangs(stageDeps(admin, r2), buildId);
      list = orderLangs([...((data ?? []) as { lang: string }[]).map((r) => r.lang).filter((l) => LANG_RE.test(l)), ...staged]);
    }
    if (list.length === 0) {
      if (step.done.length) await translationAfterPublish(admin, supabaseUrl, serviceKey, buildId, step.done);
      else await publishFailed(`locale publish ${buildId}: no staged strings to publish`);
      return;
    }
    const [lang, ...rest] = list;
    let result: LocaleStepResult;
    try {
      const [r] = await publishBuildLocales(admin, r2, buildId, [lang], true);
      result = { lang, verified: r?.verified === true };
      console.log(`ingest-catalog: locale publish ${buildId} ${lang} (worker ${WORKER_ID}): ${JSON.stringify(r)}`);
    } catch (e) {
      result = { lang, verified: false };
      await publishFailed(`locale publish ${buildId} ${lang} (worker ${WORKER_ID}) failed: ${(e as Error).message}`);
    }
    const done = [...step.done, result];
    if (rest.length) await callLocaleStep(supabaseUrl, serviceKey, { build_id: buildId, langs: rest, done });
    else await translationAfterPublish(admin, supabaseUrl, serviceKey, buildId, done);
  } catch (e) {
    await publishFailed(`locale publish chain ${buildId} (worker ${WORKER_ID}) failed: ${(e as Error).message}`);
  }
}

/** One lists publish that only logs: its caller has already answered. */
async function publishListsLogged(admin: Admin, r2: R2, buildId: string): Promise<void> {
  try {
    const r = await publishLists(buildId, listPublishDeps(admin, r2));
    if (r.blocked) await publishFailed(`lists publish ${buildId} (worker ${WORKER_ID}) blocked: ${r.blocked.code} ${r.blocked.message}`);
    else console.log(`ingest-catalog: lists publish ${buildId} (worker ${WORKER_ID}): ${JSON.stringify(r)}`);
  } catch (e) {
    await publishFailed(`lists publish ${buildId} (worker ${WORKER_ID}) failed: ${(e as Error).message}`);
  }
}

type Nat = { channel: string; patch_version: string; build_number: string };

/**
 * The build row an `init` writes into (migration 20261114120000): ALWAYS a new
 * staging row. Writing into the published one is what let readers see half an
 * upload, and reusing another run's staging row would mix two extracts — a
 * resumed run passes its stored build_id and never calls `init`. Without the
 * migration (coordinates still unique): the old natural-key upsert.
 */
async function initBuildRow(admin: Admin, nat: Nat, meta: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin.from('codex_builds').insert({ ...nat, ...meta }).select('id').single();
  if (!error) return (data as { id: string }).id;
  if (!isLegacyNatkeyConflict(error)) throw error;
  const legacy = await admin
    .from('codex_builds')
    .upsert({ ...nat, ...meta }, { onConflict: 'channel,patch_version,build_number' })
    .select('id')
    .single();
  if (legacy.error) throw legacy.error;
  return (legacy.data as { id: string }).id;
}

/**
 * A clear op empties a table on purpose: record it as written by the run, so
 * finalize does not copy the predecessor's rows back (CLEAR_OP_TABLES). Without
 * the migration the table is missing — nothing to record.
 */
async function markCleared(admin: Admin, op: string, buildId: string): Promise<void> {
  const table = CLEAR_OP_TABLES[op];
  if (!table || !BUILD_ID_RE.test(buildId)) return;
  const { error } = await admin.from('codex_build_touched')
    .upsert({ build_id: buildId, table_name: table }, { onConflict: 'build_id,table_name', ignoreDuplicates: true });
  if (error && !isRebuildUnavailable(error)) throw error;
}

/** The R2 strings could not be copied: the switch waits, the uploader retries finalize. */
class LocaleCopyError extends Error {}

/**
 * Before the switch: copy every table a re-upload skipped from the build it
 * replaces, and that build's R2 strings when the run sent none (synchronously,
 * so the new build never goes live without them). Null without the migration.
 * Throws LocaleCopyError when the copy failed — the predecessor is superseded
 * (and deleted an hour later) by the switch, so it must not happen first.
 */
async function prepareSwitch(
  admin: Admin,
  buildId: string,
): Promise<{ plan: RebuildPlan; locale: unknown } | null> {
  let plan: RebuildPlan;
  try {
    plan = await prepareRebuild({
      async predecessor(id) {
        const { data, error } = await admin.rpc('codex_build_predecessor', { p_build_id: id });
        if (error) throw error;
        return typeof data === 'string' && data ? data : null;
      },
      async touched(id) {
        const { data, error } = await admin.from('codex_build_touched').select('table_name').eq('build_id', id);
        if (error) throw error;
        return new Set(((data ?? []) as { table_name: string }[]).map((r) => r.table_name));
      },
      async clone(id, table, limit) {
        const { data, error } = await admin.rpc('codex_clone_untouched', { p_build_id: id, p_table: table, p_limit: limit });
        if (error) throw error;
        const r = (data ?? {}) as { copied?: number; done?: boolean };
        return { copied: Number(r.copied ?? 0), done: r.done === true };
      },
    }, buildId);
  } catch (e) {
    if (isRebuildUnavailable(e)) return null;
    throw e;
  }
  let locale: unknown = null;
  if (plan.copyLocaleFrom) {
    const r2 = r2FromEnv((k) => Deno.env.get(k));
    if (!r2) {
      locale = 'r2_not_configured';
    } else {
      const blocked = await r2WriteBlocked(r2).catch((e) => ({ code: `usage_check_failed: ${(e as Error).message}` }));
      if (blocked) {
        // The cost guard wins: the catalog switches, strings fall back per key.
        console.error(`ingest-catalog: locale copy ${plan.copyLocaleFrom} -> ${buildId} skipped: ${blocked.code}`);
        locale = { skipped: blocked.code };
      } else {
        let results;
        try {
          results = await copyBuildLocales(publishDeps(admin, r2), plan.copyLocaleFrom, buildId);
        } catch (e) {
          throw new LocaleCopyError((e as Error).message);
        }
        const bad = results.filter((r) => r.status === 'incomplete' || (r.status === 'copied' && !r.verified));
        if (bad.length > 0) throw new LocaleCopyError(`not copied: ${bad.map((r) => r.lang).join(', ')}`);
        locale = results.map((r) => `${r.lang}:${r.status}`);
      }
    }
  }
  return { plan, locale };
}

/** Publishes the given languages (null = every language the build has rows for or staged during its upload). */
async function publishBuildLocales(
  admin: Admin,
  r2: R2,
  buildId: string,
  langs: string[] | null,
  deleteSource: boolean,
  gateChecked = false,
): Promise<PublishResult[]> {
  if (!gateChecked) {
    const blocked = await r2WriteBlocked(r2);
    if (blocked) throw new Error(`${blocked.code}: ${blocked.message}`);
  }
  const deps = stageDeps(admin, r2);
  let list = langs;
  if (!list) {
    const { data, error } = await admin.rpc('codex_locale_langs', { p_build_id: buildId });
    if (error) throw error;
    const withRows = ((data ?? []) as { lang: string }[]).map((r) => r.lang).filter((l) => LANG_RE.test(l));
    list = orderLangs([...withRows, ...await stagedLangs(deps, buildId)]);
  }
  const results: PublishResult[] = [];
  for (const lang of list) {
    // A staged language is complete in R2; rows it still has are a replayed chunk and must not replace it.
    results.push(await settleStaged(deps, buildId, lang) ?? await publishLocale(deps, buildId, lang, { deleteSource }));
  }
  return results;
}

/**
 * Verified publish -> translation jobs (docs/translation/ARCHITECTURE.md).
 * Fire-and-forget: logs, never throws, never fails the ingest.
 */
async function translationAfterPublish(
  admin: Admin,
  supabaseUrl: string,
  serviceKey: string,
  buildId: string,
  results: readonly LocaleStepResult[],
): Promise<void> {
  const r = await enqueueTranslationJobs(
    {
      async isEnabled() {
        const { data, error } = await admin.from('translation_settings').select('enabled').eq('id', 1).maybeSingle();
        if (error) throw error;
        return (data as { enabled?: boolean } | null)?.enabled === true;
      },
      async approvedLangs() {
        const { data, error } = await admin.from('translation_languages').select('lang').eq('approved', true);
        if (error) throw error;
        return ((data ?? []) as { lang: string }[]).map((x) => x.lang);
      },
      async previousBuildId(id) {
        const { data: cur, error: e1 } = await admin
          .from('codex_builds').select('channel, finalized_at').eq('id', id).maybeSingle();
        if (e1) throw e1;
        const c = cur as { channel?: string; finalized_at?: string | null } | null;
        if (!c?.channel || !c.finalized_at) return null;
        const { data, error } = await admin
          .from('codex_builds').select('id')
          .eq('channel', c.channel).neq('id', id).not('finalized_at', 'is', null).is('superseded_at', null)
          .lt('finalized_at', c.finalized_at)
          .order('finalized_at', { ascending: false }).limit(1);
        if (error) throw error;
        return ((data ?? []) as { id: string }[])[0]?.id ?? null;
      },
      async insertJobs(rows) {
        const { error } = await admin
          .from('translation_jobs')
          .upsert(rows, { onConflict: 'build_id,lang,mode', ignoreDuplicates: true });
        if (error) throw error;
      },
    },
    buildId,
    results.map((x) => ({ lang: x.lang, verified: x.verified })),
    async () => {
      const res = await fetch(`${supabaseUrl}/functions/v1/translate-orchestrator`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ op: 'tick' }),
        signal: AbortSignal.timeout(120_000),
      });
      console.log(`ingest-catalog: translate tick ${buildId}: ${res.status}`);
    },
  );
  console.log(`ingest-catalog: translation ${buildId}: ${JSON.stringify(r)}`);
}

/** What `server:ingest_timeout` carries: the op, the table and the batch size, never row content. */
function timeoutProps(op: string, body: Record<string, unknown>): Record<string, unknown> {
  const table = typeof body.table === 'string' && /^[a-z0-9_]{1,64}$/.test(body.table) ? body.table : null;
  return { op: op.slice(0, 40), table, rows: Array.isArray(body.rows) ? body.rows.length : null };
}

Deno.serve(withPosthog('ingest-catalog', async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceKey) return json({ error: 'server_misconfigured' }, 500);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // === Auth: seed-token OR collaborator-jwt+release-token ===
  const seedToken = req.headers.get('x-sc-seed-token');
  const authHeader = req.headers.get('authorization');
  const releaseToken = req.headers.get('x-sc-release-token');

  let authed = false;
  if (authHeader && serviceKey && safeEqual(authHeader, `Bearer ${serviceKey}`)) {
    authed = true;
  } else if (seedToken) {
    const { data: tok } = await admin
      .from('codex_seed_tokens')
      .select('token, expires_at, disabled')
      .eq('token', seedToken)
      .maybeSingle();
    if (
      tok && !(tok as { disabled?: boolean }).disabled &&
      (!(tok as { expires_at?: string }).expires_at ||
        new Date((tok as { expires_at: string }).expires_at) > new Date())
    ) {
      authed = true;
    } else {
      return json({ error: 'forbidden', message: 'invalid seed token' }, 403);
    }
  } else if (authHeader && anonKey) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: 'unauthorized' }, 401);
    // is_collaborator(): approved + not suspended; asked with the caller's own client (reads auth.uid()).
    const { data: isCollaborator } = await userClient.rpc('is_collaborator');
    if (isCollaborator !== true) return json({ error: 'forbidden' }, 403);
    if (!releaseToken) return json({ error: 'missing_release_token' }, 400);
    // is_current was dropped by the desktop-channels migration; a known,
    // non-revoked token is valid (mirrors desktop-latest / ingest-bundle).
    // product='uploader' only — the Starscape tray app bakes a release token into
    // a public, unsigned binary, so an unscoped match would accept it here too.
    const { data: release, error: relErr } = await admin
      .from('desktop_releases').select('id, token_revoked')
      .eq('release_token', releaseToken).eq('product', 'uploader').maybeSingle();
    if (relErr) return json({ error: 'server_misconfigured', message: relErr.message }, 500);
    if (!release || (release as { token_revoked: boolean }).token_revoked) {
      return json({ error: 'forbidden', message: 'release token invalid/revoked' }, 403);
    }
    authed = true;
  }
  if (!authed) return json({ error: 'unauthorized' }, 401);

  // === Parse body ===
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  const op = String(body.op ?? '');

  try {
    if (op === 'init') {
      const b = (body.build ?? {}) as Record<string, unknown>;
      const channel = String(b.channel ?? '').trim();
      const patch = String(b.patch_version ?? '').trim();
      const build = String(b.build_number ?? '').trim();
      if (!channel || !patch) return json({ error: 'invalid_body', message: 'channel + patch_version required' }, 400);
      const buildId = await initBuildRow(admin, { channel, patch_version: patch, build_number: build }, {
        schema_version: b.schema_version ?? 1,
        quality_score: b.quality_score ?? null,
        tool_version: b.tool_version ?? null,
        entity_counts: b.entity_counts ?? {},
        manifest: b.manifest ?? {},
        // The game's build_manifest.id (uploader); absent -> keep what is stored.
        ...(b.game_build_manifest && typeof b.game_build_manifest === 'object' && !Array.isArray(b.game_build_manifest)
          ? { game_build_manifest: b.game_build_manifest }
          : {}),
        extracted_at: new Date().toISOString(),
      });
      return json({ ok: true, build_id: buildId });
    }

    if (op === 'upsert') {
      const table = String(body.table ?? '');
      const rows = body.rows as unknown[];
      if (!CATALOG_TABLES.has(table)) return json({ error: 'invalid_body', message: 'bad table' }, 400);
      if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'invalid_body', message: 'rows required' }, 400);
      // CIG's literal "UNDEFINED" type / sub_type is no value -> null.
      const clean = rows.map(nullUndefinedPlaceholders);
      const upserted = await writeRows(admin, table, clean, NAT_CONFLICT);
      return json({ ok: true, upserted });
    }

    if (op === 'carry') {
      const buildId = String(body.build_id ?? '');
      if (!BUILD_ID_RE.test(buildId)) return json({ error: 'invalid_body', message: 'build_id (uuid) required' }, 400);
      const parsed = parseCarry(body);
      if (!parsed.ok) return json({ error: 'invalid_body', message: parsed.message }, 400);
      const { table, rows, set } = parsed.value;
      const { data, error } = await admin.rpc('codex_carry_over', {
        p_table: table, p_build_id: buildId, p_rows: rows, p_set: set,
      });
      if (error) {
        if (isCarryUnavailable(error)) return json({ ok: true, degraded: 'no_carry' });
        throw error;
      }
      const r = (data ?? {}) as { kept?: number; copied?: number; missing?: number[]; invalid?: number };
      return json({ ok: true, kept: r.kept ?? 0, copied: r.copied ?? 0, missing: r.missing ?? [], invalid: r.invalid ?? 0 });
    }

    if (op === 'prune') {
      const buildId = String(body.build_id ?? '');
      if (!BUILD_ID_RE.test(buildId)) return json({ error: 'invalid_body', message: 'build_id (uuid) required' }, 400);
      const parsed = parsePrune(body);
      if (!parsed.ok) return json({ error: 'invalid_body', message: parsed.message }, 400);
      const { data, error } = await admin.rpc('codex_prune_build', {
        p_table: parsed.value.table, p_build_id: buildId, p_keys: parsed.value.keys,
      });
      if (error) {
        if (isCarryUnavailable(error)) return json({ ok: true, degraded: 'no_carry' });
        throw error;
      }
      return json({ ok: true, deleted: Number(data ?? 0) });
    }

    if (op === 'keybinds') {
      const rows = body.rows as unknown[];
      if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'invalid_body', message: 'rows required' }, 400);
      // Keyed on the build since 20261114120000; before it, on the coordinates.
      let { error } = await admin
        .from('codex_keybinds')
        .upsert(rows, { onConflict: 'build_id,actionmap,action_name' });
      if (error && (error as { code?: string }).code === '42P10') {
        ({ error } = await admin
          .from('codex_keybinds')
          .upsert(rows, { onConflict: 'channel,patch_version,build_number,actionmap,action_name' }));
      }
      if (error) throw error;
      return json({ ok: true, upserted: rows.length });
    }

    if (op === 'strings') {
      const rows = body.rows as unknown[];
      if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'invalid_body', message: 'rows required' }, 400);
      // Derived from the payloads since 20261102100000: accepted, nothing stored.
      const upserted = await writeRows(admin, 'codex_entity_strings', rows, 'build_id,entity_class_name,lang,field');
      return json({ ok: true, upserted, ...(upserted === 0 ? { derived: true } : {}) });
    }

    if (op === 'ports') {
      const rows = body.rows as unknown[];
      if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'invalid_body', message: 'rows required' }, 400);
      // Idempotent per slice (_port-row.ts): a repeated or resumed slice writes the same rows again.
      return json({ ok: true, ...(await writePorts(() => admin.from('codex_item_ports'), rows as Record<string, unknown>[])) });
    }

    if (op === 'locale_strings') {
      const rows = body.rows as unknown[];
      if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'invalid_body', message: 'rows required' }, 400);
      // ALL languages are kept (since the translation pipeline): English is the
      // source and CIG's own tables are translation memory / few-shot context.
      const { error } = await admin
        .from('codex_locale_strings')
        .upsert(rows, { onConflict: 'build_id,lang,key' });
      if (error) throw error;
      return json({ ok: true, upserted: rows.length });
    }

    if (op === 'locale_stage') {
      const buildId = String(body.build_id ?? '');
      const lang = String(body.lang ?? '');
      const rows = body.rows;
      if (!BUILD_ID_RE.test(buildId) || !LANG_RE.test(lang) || !Number.isInteger(rows) || (rows as number) < 1) {
        return json({ error: 'invalid_body', message: 'build_id (uuid), lang and rows (count) required' }, 400);
      }
      // Not staged is no error: the rows stay and are published after finalize.
      const r2 = r2FromEnv((k) => Deno.env.get(k));
      if (!r2) return json({ ok: true, staged: false, reason: 'r2_not_configured' });
      const blocked = await r2WriteBlocked(r2);
      if (blocked) return json({ ok: true, staged: false, reason: blocked.code });
      const result = await stageLocale(stageDeps(admin, r2), buildId, lang, rows as number);
      console.log(`ingest-catalog: locale stage ${buildId} ${lang} (worker ${WORKER_ID}): ${JSON.stringify(result)}`);
      return json({ ok: true, ...result });
    }

    if (op === 'preview') {
      // Upload a single preview image (base64) to the public codex-previews
      // bucket at <build_number>/<name>. Only the deduped, actually-used files
      // are sent by the seeder, so the bucket holds just the final art.
      const build = String(body.build_number ?? '').trim();
      const name = String(body.name ?? '').trim();
      const b64 = String(body.content_base64 ?? '');
      if (!build || !name || !b64) return json({ error: 'invalid_body', message: 'build_number+name+content_base64 required' }, 400);
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const path = `${build}/${name}`;
      const { error } = await admin.storage
        .from('codex-previews')
        .upload(path, bytes, { contentType: 'image/webp', upsert: true });
      if (error) throw error;
      return json({ ok: true, path });
    }

    if (op === 'missions') {
      const buildId = String(body.build_id ?? '');
      const list = body.rows as unknown[];
      if (!buildId || !Array.isArray(list) || list.length === 0 || list.length > MAX_MISSION_ROWS) {
        return json({ error: 'invalid_body', message: 'build_id + 1..' + MAX_MISSION_ROWS + ' rows required' }, 400);
      }
      const { data: b, error: bErr } = await admin
        .from('codex_builds').select('channel,patch_version,build_number').eq('id', buildId).maybeSingle();
      if (bErr) throw bErr;
      if (!b) return json({ error: 'invalid_body', message: 'unknown build' }, 400);
      const nat = b as { channel: string; patch_version: string; build_number: string };
      const rows = parseMissions(list, { build_id: buildId, ...nat });
      if (rows.length === 0) return json({ ok: true, upserted: 0 });
      const { error } = await admin.from('codex_missions').upsert(rows, { onConflict: 'build_id,class_name' });
      if (error) throw error;
      return json({ ok: true, upserted: rows.length });
    }

    if (op === 'clear_locations') {
      const buildId = String(body.build_id ?? '');
      if (!buildId) return json({ error: 'invalid_body' }, 400);
      const { error } = await admin.from('codex_locations').delete().eq('build_id', buildId);
      if (error) throw error;
      await markCleared(admin, op, buildId);
      return json({ ok: true });
    }

    if (op === 'locations') {
      const buildId = String(body.build_id ?? '');
      const list = body.rows as unknown[];
      if (!buildId || !Array.isArray(list) || list.length === 0 || list.length > MAX_LOCATION_ROWS) {
        return json({ error: 'invalid_body', message: 'build_id + 1..' + MAX_LOCATION_ROWS + ' rows required' }, 400);
      }
      const rows = parseLocations(list, buildId);
      if (rows.length === 0) return json({ ok: true, upserted: 0 });
      const { error } = await admin.from('codex_locations').upsert(rows, { onConflict: 'build_id,id' });
      if (error) throw error;
      return json({ ok: true, upserted: rows.length });
    }

    if (op === 'clear_ports') {
      const buildId = String(body.build_id ?? '');
      if (!buildId) return json({ error: 'invalid_body' }, 400);
      const { error } = await admin.from('codex_item_ports').delete().eq('build_id', buildId);
      if (error) throw error;
      await markCleared(admin, op, buildId);
      return json({ ok: true });
    }

    if (op === 'silhouettes') {
      const rows = body.rows as unknown[];
      if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'invalid_body', message: 'rows required' }, 400);
      const clean = (rows as Record<string, unknown>[]).map(sanitizeSilhouetteRow);
      // Forward-compat degrade (mirrors `ports`): a project without the
      // additive codex_silhouettes migration applied yet must not fail the
      // whole catalog run — the caller's finalize still succeeds, just
      // without Holotable art for this build.
      let error: unknown = null;
      try {
        const upserted = await writeRows(admin, 'codex_silhouettes', clean, SILHOUETTE_CONFLICT);
        return json({ ok: true, upserted });
      } catch (e) {
        error = e;
      }
      const msg = ((error as { message?: string })?.message ?? '').toLowerCase();
      const missingTable = msg.includes('could not find the table') || msg.includes('does not exist') ||
        (error as { code?: string })?.code === 'PGRST205' || (error as { code?: string })?.code === '42P01';
      if (!missingTable) throw error;
      return json({ ok: true, upserted: 0, degraded: 'no_silhouettes_table' });
    }

    if (op === 'clear_silhouettes') {
      const buildId = String(body.build_id ?? '');
      if (!buildId) return json({ error: 'invalid_body' }, 400);
      // The base table since 20261102100000 (the view cannot be deleted from).
      let { error } = await admin.from('codex_silhouettes_rows').delete().eq('build_id', buildId);
      if (error && ((error as { code?: string }).code === 'PGRST205' || (error as { code?: string }).code === '42P01')) {
        ({ error } = await admin.from('codex_silhouettes').delete().eq('build_id', buildId));
      }
      if (!error) {
        await markCleared(admin, op, buildId);
        return json({ ok: true });
      }
      const msg = ((error as { message?: string })?.message ?? '').toLowerCase();
      const missingTable = msg.includes('could not find the table') || msg.includes('does not exist') ||
        (error as { code?: string })?.code === 'PGRST205' || (error as { code?: string })?.code === '42P01';
      if (!missingTable) throw error;
      return json({ ok: true, degraded: 'no_silhouettes_table' });
    }

    if (op === 'silhouette_skips') {
      const buildId = String(body.build_id ?? '');
      if (!buildId) return json({ error: 'invalid_body', message: 'build_id required' }, 400);
      const rows = parseSkips(body.rows, buildId);
      if (!rows) return json({ error: 'invalid_body', message: 'rows must be a list' }, 400);
      // The whole list in one call, so replace instead of merge: a hull that
      // got its outline in this run must lose its old reason. Missing table
      // (migration 20261102200000 not applied) degrades like `silhouettes`.
      const skipsMissing = (error: unknown) => {
        const msg = ((error as { message?: string })?.message ?? '').toLowerCase();
        const code = (error as { code?: string })?.code;
        return msg.includes('could not find the table') || msg.includes('does not exist') ||
          code === 'PGRST205' || code === '42P01';
      };
      const { error: delErr } = await admin.from('codex_silhouette_skips').delete().eq('build_id', buildId);
      if (delErr) {
        if (skipsMissing(delErr)) return json({ ok: true, stored: 0, degraded: 'no_skips_table' });
        throw delErr;
      }
      for (let i = 0; i < rows.length; i += 1000) {
        const { error } = await admin.from('codex_silhouette_skips').insert(rows.slice(i, i + 1000));
        if (error) throw error;
      }
      await markCleared(admin, op, buildId);
      return json({ ok: true, stored: rows.length });
    }

    if (op === 'constellation') {
      // Verse-hub constellation: the uploader sends every ship silhouette's
      // precomputed 7 stars; we keep the patch's newest vehicle (see
      // _constellation.ts). The first pick per patch line is locked: a later
      // build of the same patch never overwrites it. Missing
      // verse_constellations table degrades like `silhouettes` — the catalog
      // run must not fail over it.
      const buildId = String(body.build_id ?? '');
      if (!buildId) return json({ error: 'invalid_body', message: 'build_id required' }, 400);
      const candidates = sanitizeCandidates(body.candidates);
      if (candidates.length === 0) return json({ ok: true, skipped: 'no_candidates' });

      const { data: build, error: bErr } = await admin
        .from('codex_builds').select('patch_version').eq('id', buildId).maybeSingle();
      if (bErr) throw bErr;
      if (!build) return json({ error: 'invalid_body', message: 'unknown build_id' }, 400);
      const patchLine = patchLineOf((build as { patch_version?: string }).patch_version);
      if (!patchLine) return json({ ok: true, skipped: 'no_patch_line' });

      const constellationMissing = (error: unknown) => {
        const msg = ((error as { message?: string })?.message ?? '').toLowerCase();
        const code = (error as { code?: string })?.code;
        return msg.includes('could not find the table') || msg.includes('does not exist') ||
          code === 'PGRST205' || code === '42P01';
      };
      // Server-side rule (migration 20261117204000): keep every hull's stars, then
      // verse_constellation_lock heals stored lines and locks this line's first
      // pick (new ships of the patch line, else the newest of the last line that
      // had some; never a variant / display / mission copy). Old uploaders send
      // the same body, so nothing depends on a new client. A database without the
      // migration falls through to the in-function pick below.
      try {
        for (const rows of candidateRowChunks(buildId, candidates)) {
          const { error } = await admin.from('verse_constellation_candidates')
            .upsert(rows, { onConflict: 'build_id,class_name' });
          if (error) throw error;
        }
        const { data, error } = await admin.rpc('verse_constellation_lock', {
          p_patch_line: patchLine,
          p_build_id: buildId,
        });
        if (error) throw error;
        return json((data as Record<string, unknown> | null) ?? { ok: true, skipped: 'no_candidates' });
      } catch (e) {
        if (!isMissingServerRule(e)) throw e;
      }

      const store: ConstellationStore = {
        async find(line) {
          const { data, error } = await admin.from('verse_constellations')
            .select('patch_line, class_name, kind, points, source_build_id')
            .eq('patch_line', line).maybeSingle();
          if (error) throw error;
          return (data as ConstellationRow | null) ?? null;
        },
        async insertIfAbsent(row) {
          // ignoreDuplicates = INSERT ... ON CONFLICT (patch_line) DO NOTHING;
          // the returned rows are empty when the patch line already had one.
          const { data, error } = await admin.from('verse_constellations')
            .upsert(row, { onConflict: 'patch_line', ignoreDuplicates: true })
            .select('patch_line');
          if (error) throw error;
          return (data ?? []).length > 0;
        },
      };
      const lockedReply = (row: ConstellationRow) =>
        json({ ok: true, locked: true, patch_line: row.patch_line, class_name: row.class_name, kind: row.kind });

      // Already locked: skip the candidate scoring (two paged scans) entirely.
      let existing: ConstellationRow | null;
      try {
        existing = await store.find(patchLine);
      } catch (e) {
        if (!constellationMissing(e)) throw e;
        return json({ ok: true, degraded: 'no_constellations_table' });
      }
      if (existing) return lockedReply(existing);

      const names = candidates.map((c) => c.class_name);
      const PAGE = 1000;
      const NAME_CHUNK = 100;
      // Drop AI/template variants the extractor flagged on this build's ships.
      const playable = new Set<string>();
      for (let i = 0; i < names.length; i += NAME_CHUNK) {
        const { data, error } = await admin.from('codex_ships').select('class_name')
          .eq('build_id', buildId).eq('is_variant', false).in('class_name', names.slice(i, i + NAME_CHUNK));
        if (error) throw error;
        for (const r of (data ?? []) as { class_name: string }[]) playable.add(r.class_name);
      }
      // No ship rows found (e.g. ships not uploaded yet): judge every candidate.
      const pool = playable.size > 0 ? candidates.filter((c) => playable.has(c.class_name)) : candidates;

      const seenRows: { class_name: string; created_at: string }[] = [];
      const poolNames = pool.map((c) => c.class_name);
      for (let i = 0; i < poolNames.length; i += NAME_CHUNK) {
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await admin.from('codex_ships').select('class_name, created_at')
            .neq('build_id', buildId).in('class_name', poolNames.slice(i, i + NAME_CHUNK))
            .order('id', { ascending: true }).range(from, from + PAGE - 1);
          if (error) throw error;
          const page = (data ?? []) as { class_name: string; created_at: string }[];
          seenRows.push(...page);
          if (page.length < PAGE) break;
        }
      }
      const pick = pickNewest(pool, earliestByClass(seenRows));
      if (!pick) return json({ ok: true, skipped: 'no_candidates' });

      try {
        const { row, created } = await lockConstellation(store, {
          patch_line: patchLine,
          class_name: pick.class_name,
          kind: pick.kind,
          points: pick.points,
          source_build_id: buildId,
        });
        // Lost a race against a parallel upload of the same patch.
        if (!created) return lockedReply(row);
        return json({ ok: true, patch_line: patchLine, class_name: pick.class_name, kind: pick.kind });
      } catch (e) {
        if (!constellationMissing(e)) throw e;
        return json({ ok: true, degraded: 'no_constellations_table' });
      }
    }

    if (op === 'ingredients') {
      const rows = body.rows as unknown[];
      if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'invalid_body', message: 'rows required' }, 400);
      // Idempotent on the natural key: the uploader's resumable chunk sender
      // persists its cursor BEFORE the call it guards, so a run killed
      // mid-flight replays exactly one chunk on resume. A plain insert
      // duplicated those recipe rows (and `clear_ingredients` only runs when a
      // phase starts from scratch, so it could never clean them up).
      // Requires the codex_bp_ingredients_natural_idx unique index — apply the
      // migration before deploying this function.
      const { error } = await admin
        .from('codex_blueprint_ingredients')
        .upsert(rows, {
          onConflict: 'build_id,blueprint_class_name,ingredient_index',
          ignoreDuplicates: false,
        });
      if (error) throw error;
      return json({ ok: true, inserted: rows.length });
    }

    if (op === 'clear_ingredients') {
      const buildId = String(body.build_id ?? '');
      if (!buildId) return json({ error: 'invalid_body' }, 400);
      const { error } = await admin.from('codex_blueprint_ingredients').delete().eq('build_id', buildId);
      if (error) throw error;
      await markCleared(admin, op, buildId);
      return json({ ok: true });
    }

    if (op === 'finalize') {
      const buildId = String(body.build_id ?? '');
      if (!buildId) return json({ error: 'invalid_body' }, 400);
      if (body.entity_counts) {
        // A failed counts write must stop the finalize: the build would
        // otherwise go current without its entity counts (empty category
        // badges, "no blueprints" gates). The outer catch maps it to
        // 500 ingest_failed, or 503 on a statement timeout the uploader retries.
        const { error: countsErr } = await admin
          .from('codex_builds')
          .update({ entity_counts: body.entity_counts })
          .eq('id', buildId);
        if (countsErr) throw countsErr;
      }
      // A re-upload of a published game build: fill what it skipped, then switch.
      let prepared: Awaited<ReturnType<typeof prepareSwitch>>;
      try {
        prepared = await prepareSwitch(admin, buildId);
        // Languages staged during the upload: their rows are gone, so their index must be
        // in place before the switch. Not behind the R2 usage gate: one small file per
        // language, and refusing it would leave a finished upload without its strings.
        const r2 = r2FromEnv((k) => Deno.env.get(k));
        if (r2 && BUILD_ID_RE.test(buildId)) {
          const promoted = await promoteStaged(stageDeps(admin, r2), buildId).catch((e) => {
            throw new LocaleCopyError(`staged strings: ${(e as Error).message}`);
          });
          if (promoted.length) console.log(`ingest-catalog: finalize ${buildId} promoted ${promoted.join(', ')}`);
        }
      } catch (e) {
        if (!(e instanceof LocaleCopyError)) throw e;
        console.error(`ingest-catalog: finalize ${buildId} waits, locale copy failed: ${e.message}`);
        return new Response(
          JSON.stringify({ error: 'locale_copy_failed', message: e.message.slice(0, 300) }),
          { status: 503, headers: { 'content-type': 'application/json', 'retry-after': '5', ...CORS } },
        );
      }
      if (prepared?.plan.predecessor) {
        console.log(`ingest-catalog: finalize ${buildId} replaces ${prepared.plan.predecessor}: ` +
          `${JSON.stringify(prepared.plan.cloned)} locale ${JSON.stringify(prepared.locale)}`);
      }
      const { error } = await admin.rpc('set_current_codex_build', { p_build_id: buildId });
      if (error) {
        // An incomplete build never goes live; a retry of the same finalize cannot fix that.
        const refused = refusedSwitchStatus(error);
        if (refused) return json({ error: refused.code, message: (error as { message?: string }).message ?? '' }, 409);
        throw error;
      }
      const replaced = prepared?.plan.predecessor
        ? { replaces: prepared.plan.predecessor, cloned: prepared.plan.cloned, locale_copy: prepared.locale }
        : {};
      // "New / changed in patch X" and the changed class names: the cron job
      // codex-derived-refresh (~30 s each, past the 8 s RPC budget here, where
      // the old recordPatchNews call was cancelled).
      // KI patch summary, once per build (idempotent, graceful - a failure only
      // leaves the News button hidden). Fire-and-forget after the response.
      afterResponse(
        fetch(`${supabaseUrl}/functions/v1/codex-patch-summary`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${serviceKey}` },
          body: JSON.stringify({ build_id: buildId }),
          signal: AbortSignal.timeout(120_000),
        })
          .then(async (r) => console.log(`ingest-catalog: patch summary ${buildId}: ${r.status} ${(await r.text()).slice(0, 120)}`))
          .catch((e) => publishFailed(`patch summary ${buildId} failed: ${(e as Error).message}`)),
      );
      const r2 = r2FromEnv((k) => Deno.env.get(k));
      if (!r2) return json({ ok: true, current: true, ...replaced, locale_publish: 'r2_not_configured' });
      // The silhouettes as shard files: a chain of small calls of their own (this
      // worker has little CPU left after an ingest), started first so it is out
      // before the heavier work below begins. A failure only leaves the table as the source.
      afterResponse(callSilhouetteStep(supabaseUrl, serviceKey, { build_id: buildId, hop: 0 }));
      // The catalog lists as files per build: one request of their own for the same
      // reason, also started before the locale publish below, so a worker killed over
      // that one no longer takes the lists with it. The two do not meet: the lists read the
      // catalog tables and the facet RPC, never the locale rows the publish below deletes.
      // A failure only leaves the tables as the source.
      console.log(`ingest-catalog: finalize ${buildId} answered on worker ${WORKER_ID}`);
      afterResponse(callListsPublish(supabaseUrl, serviceKey, buildId));
      // After the response, and not on this worker: the uploader's finalize must
      // not wait for 11 languages, and this worker's CPU is spent (it died here
      // for 4.10.3 LIVE and no language reached R2). A chain of requests, one
      // language each (_locale-chain.ts). A failure only leaves the rows in place
      // (clients keep reading them); locale_publish or the backfill script can redo it.
      afterResponse(callLocaleStep(supabaseUrl, serviceKey, { build_id: buildId, langs: null, done: [] }));
      return json({ ok: true, current: true, ...replaced, locale_publish: 'started' });
    }

    if (op === 'locale_publish') {
      const buildId = String(body.build_id ?? '');
      const lang = body.lang === undefined || body.lang === null ? null : String(body.lang);
      if (!BUILD_ID_RE.test(buildId) || (lang !== null && !LANG_RE.test(lang))) {
        return json({ error: 'invalid_body', message: 'build_id (uuid) and optional lang required' }, 400);
      }
      const r2 = r2FromEnv((k) => Deno.env.get(k));
      if (!r2) return json({ error: 'r2_not_configured' }, 503);
      // detach (the function's own chain after finalize, service key only): answer
      // now, publish one language on this worker's own budget, hand the rest on.
      if (body.detach === true && lang === null && !!authHeader && safeEqual(authHeader, `Bearer ${serviceKey}`)) {
        const step = parseLocaleChain(buildId, body.langs, body.done);
        if (!step) return json({ error: 'invalid_body', message: 'langs / done malformed' }, 400);
        afterResponse(localeChainStep(admin, r2, supabaseUrl, serviceKey, step));
        return json({ ok: true, started: true }, 202);
      }
      const blocked = await r2WriteBlocked(r2);
      if (blocked) return json({ error: blocked.code, message: blocked.message }, blocked.status);
      const results = await publishBuildLocales(admin, r2, buildId, lang ? [lang] : null, body.delete_source === true, true);
      // A full redo (no lang) may enqueue too; idempotent per (build_id, lang).
      if (!lang) afterResponse(translationAfterPublish(admin, supabaseUrl, serviceKey, buildId, results));
      return json({ ok: true, results });
    }

    if (op === 'lists_publish') {
      const buildId = String(body.build_id ?? '');
      if (!BUILD_ID_RE.test(buildId)) return json({ error: 'invalid_body', message: 'build_id (uuid) required' }, 400);
      const r2 = r2FromEnv((k) => Deno.env.get(k));
      if (!r2) return json({ error: 'r2_not_configured' }, 503);
      // detach (the function's own call after finalize, service key only): answer now
      // and publish after the response, on this worker's own CPU budget.
      if (body.detach === true && !!authHeader && safeEqual(authHeader, `Bearer ${serviceKey}`)) {
        afterResponse(publishListsLogged(admin, r2, buildId));
        return json({ ok: true, started: true }, 202);
      }
      const result = await publishLists(buildId, listPublishDeps(admin, r2));
      if (result.blocked) return json({ error: result.blocked.code, message: result.blocked.message }, result.blocked.status);
      console.log(`ingest-catalog: lists_publish ${buildId}: ${JSON.stringify(result)}`);
      return json({ ok: true, result });
    }

    if (op === 'silhouettes_publish') {
      const buildId = String(body.build_id ?? '');
      const gen = body.gen === undefined || body.gen === null ? null : String(body.gen);
      const cursor = gen === null ? null : parseCursor(body.cursor);
      if (!BUILD_ID_RE.test(buildId) || (gen !== null && (!SILHOUETTE_GEN_RE.test(gen) || !cursor))) {
        return json({ error: 'invalid_body', message: 'build_id (uuid) required; gen needs a cursor ({kind, from} or "commit")' }, 400);
      }
      const r2 = r2FromEnv((k) => Deno.env.get(k));
      if (!r2) return json({ error: 'r2_not_configured' }, 503);
      const result: StepResult = await publishSilhouetteStep(buildId, gen, cursor, silhouettePublishDeps(admin, r2));
      if ('blocked' in result && result.blocked) {
        console.error(`ingest-catalog: silhouettes_publish ${buildId} blocked: ${result.blocked.code}`);
        return json({ error: result.blocked.code, message: result.blocked.message }, result.blocked.status);
      }
      console.log(`ingest-catalog: silhouettes_publish ${buildId}: ${JSON.stringify(result)}`);
      // Only the function itself (and an operator) may make it call itself with the service key.
      const mayChain = !!authHeader && safeEqual(authHeader, `Bearer ${serviceKey}`);
      const hop = Number.isInteger(body.hop) ? Math.max(0, body.hop as number) : 0;
      if (mayChain && body.chain === true && result.next && result.gen && hop < SILHOUETTE_CHAIN_MAX_HOPS) {
        afterResponse(callSilhouetteStep(supabaseUrl, serviceKey, { build_id: buildId, gen: result.gen, cursor: result.next, hop: hop + 1 }));
      }
      return json({ ok: true, result });
    }

    if (op === 'locale_gc') {
      // Destructive and operator-only: the uploader gates must not reach it.
      if (!(authHeader && safeEqual(authHeader, `Bearer ${serviceKey}`))) return json({ error: 'forbidden', message: 'service role only' }, 403);
      const r2 = r2FromEnv((k) => Deno.env.get(k));
      if (!r2) return json({ error: 'r2_not_configured' }, 503);
      const gcDeps = {
        async liveBuildIds() {
          const { data, error } = await admin.from('codex_builds').select('id').limit(10_000);
          if (error) throw error;
          const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
          if (ids.length >= 10_000) throw new Error('locale_gc: codex_builds read looks truncated');
          return ids;
        },
        listKeys: async (prefix: string) => (await listObjects(r2, prefix)).map((o) => o.key),
        deleteKey: (key: string) => deleteObject(r2, key),
      };
      const dryRun = body.dry_run !== false;
      const result = await gcLocalePrefixes(gcDeps, { dryRun });
      // codex-lists/ follows the same rule (live ids first, dry run default).
      const lists = await gcLocalePrefixes(gcDeps, { dryRun, root: LISTS_ROOT });
      const silhouettes = await gcLocalePrefixes(gcDeps, { dryRun, root: SILHOUETTES_ROOT });
      console.log(`ingest-catalog: locale_gc ${JSON.stringify(result)} lists ${JSON.stringify(lists)} silhouettes ${JSON.stringify(silhouettes)}`);
      return json({ ok: true, ...result, lists, silhouettes });
    }

    return json({ error: 'invalid_body', message: `unknown op '${op}'` }, 400);
  } catch (e) {
    // A cancelled statement is NOT a broken request: the batch was simply too
    // heavy for the role's statement budget. Classifying it separately lets the
    // uploader do the only thing that actually helps — halve the batch and
    // retry — instead of treating a whole multi-hour run as failed. 503 +
    // Retry-After also stops any generic client from hammering it.
    const err = e as { code?: string; message?: string };
    const rawMsg = err?.message ?? String(e);
    // An upstream 520/502 arrives as a whole HTML page; keep one line.
    const msg = /<\s*(!doctype|html)\b/i.test(rawMsg)
      ? `[HTML error page: ${(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawMsg)?.[1] ?? 'no title').replace(/\s+/g, ' ').trim().slice(0, 160)}]`
      : rawMsg.slice(0, 500);
    const timedOut = err?.code === '57014' || /statement timeout|canceling statement/i.test(msg);
    if (timedOut) {
      // Expected and self-healing: an event of its own, not an $exception.
      return reportAs(new Response(
        JSON.stringify({ error: 'ingest_timeout', code: err?.code ?? '57014', message: msg }),
        { status: 503, headers: { 'content-type': 'application/json', 'retry-after': '2', ...CORS } },
      ), INGEST_TIMEOUT_EVENT, timeoutProps(op, body));
    }
    return json({ error: 'ingest_failed', code: err?.code ?? null, message: msg }, 500);
  }
}));
