/**
 * Skin upload — pushes a hull3d export (glb models + webp icons + skins.json)
 * to Supabase via the `ingest-skins` edge function. No service-role secret in
 * this binary: the function hands back short-lived signed upload URLs, we PUT
 * each asset straight into the public `ship-skins` bucket, then `commit` the
 * catalog rows. Auth mirrors the bundle upload (user JWT + release token).
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_BASE, RELEASE_TOKEN, TOOL_VERSION } from '../lib/release-token.js';
import { isInterrupt, PausedError, type PauseControl } from '../lib/pause-control.js';
import { HttpError, refusalOf } from '../lib/http-refusal.js';
import { damageOf, local } from '../lib/local-failure.js';
import { fetchWithTimeout, isTimeout, putTimeoutMs } from '../lib/fetch-timeout.js';
import {
  isSkinGateCode,
  type SkinGateCode,
  type SkinUploadOutcome,
  type StandalonePackageTally,
} from '../lib/skin-upload-summary.js';
import { isShipFolder, mapLimit, withRetry } from '../lib/asset-package.js';
import { exportRootOf, NO_STORAGE, uploadPackage, type PackageUploadResult } from './asset-package-ingest.js';
import { uploadBlueprint, type BlueprintUploadResult } from './blueprint-ingest.js';

interface SkinCatalogEntry {
  id: string;
  name: string;
  description?: string;
  source?: string;
  name_verified?: boolean;
  model?: string | null; // relative path inside the export dir, e.g. models/X.glb
  icon?: string | null; // relative path, e.g. icons/X.webp
  model_mb?: number;
  /** Why the build has no hull; next to `model`, on the paint it hangs off. */
  error?: string;
}

interface SkinCatalog {
  ship: string;
  skins: SkinCatalogEntry[];
}

export interface SkinUploadResult {
  ok: boolean;
  ship_id: string;
  uploaded?: number;
  committed?: number;
  error?: string;
  /** True when skipped because the ship was already uploaded in a prior run. */
  cached?: boolean;
  /**
   * True when the ship built no usable livery at all — a successful no-op, not
   * a failure. Since #512 the build manifest requires a ship to resolve at
   * least one material, so this should be the exception (a ship whose paints
   * all fail to export) rather than the rule; before that the gate admitted
   * anything with a hull and most of a whole-catalog run landed here.
   */
  empty?: boolean;
  /**
   * Set when `ingest-skins` refused to sign because the R2 cost gate is
   * closed. The run stops at this ship: every later ship would be refused the
   * same way, so continuing only floods the log with one failure per ship.
   */
  gate?: SkinGateCode;
  /**
   * Outcome of the 3D asset package upload for this ship (absent when the
   * export carries no package.json). A failed package never fails the ship:
   * the hull and liveries are already live, the next run retries the package.
   */
  package?: PackageUploadResult;
  /**
   * Outcome of the blueprint drawings (docs/blueprint.md). Like the package, a
   * failed blueprint never fails the ship.
   */
  blueprint?: BlueprintUploadResult;
  /** The server refused it for good (`lib/http-refusal`): trying again ends the same way. */
  refused?: true;
  /** It failed on this PC: a file of the build is gone or cannot be read. */
  damaged?: true;
}

type LogFn = (message: string, level?: 'info' | 'warn' | 'error') => void;

/**
 * Either a fixed bearer token or a getter for a FRESH one. Skin uploads move
 * multi-GB models per ship and can run for hours, so — exactly like the catalog
 * upload — a token captured once goes stale mid-run. A getter (wired in main to
 * `ensureAccessToken`) keeps every `ingest-skins` call authorised.
 */
export type SkinToken = string | (() => string | Promise<string>);

/**
 * Resume + pause wiring. All optional — omitting `hooks` keeps the original
 * one-shot behaviour.
 */
export interface SkinUploadHooks {
  /** Cooperative pause/cancel, checked between ships. */
  control?: PauseControl;
  /**
   * Awaited at the same boundaries as the pause checkpoint. Re-reads the LIVE
   * performance profile per call, so a mid-run switch is picked up by the next
   * ship / asset rather than only by the next run.
   */
  pace?: () => Promise<void>;
  /** Backoff sleep between retries of a transient sign/commit refusal (tests inject a no-op). */
  sleep?: (ms: number) => Promise<void>;
  /** Fired when a ship is fully committed, so a kill can't lose the progress. */
  onShipDone?: (shipId: string) => void;
  /** Output folder of the 3D build. Default: the folder the first ship lies in. */
  exportRoot?: string;
  /**
   * Fired after every ship, whatever its outcome. The upload stage is a single
   * multi-minute `await` from the renderer's point of view, so without this the
   * progress card has nothing to paint and the run reads as frozen.
   */
  onProgress?: (done: number, total: number, shipId: string) => void;
  /**
   * Fired after every FPS weapon / item / armor package. That phase runs after
   * the last ship inside the same call and can take hours (thousands of armor
   * packages), so it needs its own bar — otherwise the card sits on
   * "312 / 312" and reads as hung.
   */
  onPackageProgress?: (kind: PackageKind, done: number, total: number, className: string) => void;
  /** Fired once per package kind: how many of its packages are live now, and the gate that stopped it. */
  onPackagesDone?: (tally: StandalonePackageTally) => void;
}

/** Package kinds uploaded after the ships, in run order. */
export type PackageKind = 'fps_weapon' | 'item' | 'armor';

/** Packages of one kind uploaded at once. Each is a sign → PUT → commit round trip. */
const PACKAGE_CONCURRENCY = 4;

const fnUrl = (name: string): string => `${API_BASE}/functions/v1/${name}`;

interface SignedUpload {
  path: string;
  token: string;
  signedUrl: string;
  /** Shared hull already stored under this content address — nothing to PUT. */
  exists?: boolean;
}

/**
 * Hex SHA-256 of a hull glb. Variants of a ship often carry byte-identical
 * hulls; with the hash, `ingest-skins` (R2 mode) stores the hull once under
 * `_hulls/<sha256>.glb` and points every variant at it. A function without
 * that support ignores the field and answers with the per-ship path.
 */
function sha256Of(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** Deadline for one ingest-skins sign/commit call. */
const INGEST_TIMEOUT_MS = 60_000;

async function callIngest(
  getToken: () => string | Promise<string>,
  body: unknown,
): Promise<IngestReply> {
  const accessToken = await getToken();
  const res = await fetchWithTimeout(fnUrl('ingest-skins'), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
      'x-sc-release-token': RELEASE_TOKEN,
      'x-sc-tool-version': TOOL_VERSION,
    },
    body: JSON.stringify(body),
  }, INGEST_TIMEOUT_MS);
  // A deadline hit while reading the body is a failure of this ship (the
  // per-ship catch reports it), never an empty reply.
  const json = (await res.json().catch((e: unknown) => {
    if (isTimeout(e)) throw e;
    return {};
  })) as Record<string, unknown>;
  return {
    ok: res.ok,
    status: res.status,
    json,
    error: res.ok ? undefined : ((json['error'] as string) ?? `HTTP ${res.status}`),
  };
}

interface IngestReply {
  ok: boolean;
  status?: number;
  json: Record<string, unknown>;
  error?: string;
}

/** A 503 the function marked `transient` (R2 refused or timed out) — worth another try. */
class TransientReply extends Error {
  constructor(public readonly reply: IngestReply) {
    super(reply.error ?? 'transient ingest-skins failure');
  }
}

/** True for a 503 with `transient: true`; a gate 503 (r2_usage_unknown) carries no flag and stays final. */
export function isTransientReply(r: IngestReply): boolean {
  return !r.ok && r.status === 503 && r.json['transient'] === true;
}

/**
 * One sign/commit call, retried with backoff while the function answers a
 * transient 503 (#365: an R2 hiccup while checking or pruning used to fail the
 * ship for the whole run). Every call is idempotent: sign hands out fresh URLs,
 * commit upserts and prunes. After the last retry the 503 reply is returned.
 */
async function callIngestRetrying(
  getToken: () => string | Promise<string>,
  body: unknown,
  sleep?: (ms: number) => Promise<void>,
): Promise<IngestReply> {
  return withRetry(
    async () => {
      const r = await callIngest(getToken, body);
      if (isTransientReply(r)) throw new TransientReply(r);
      return r;
    },
    { retryable: (e) => e instanceof TransientReply, ...(sleep ? { sleep } : {}) },
  ).catch((e: unknown) => {
    if (e instanceof TransientReply) return e.reply;
    throw e;
  });
}

async function putSigned(u: SignedUpload | undefined, file: string, contentType: string): Promise<void> {
  if (!u) throw new Error('no signed url for object');
  const url = u.signedUrl.startsWith('http') ? u.signedUrl : `${API_BASE}${u.signedUrl}`;
  const bytes = await local(() => readFileSync(file));
  // Deadline scales with the object: 60 s + 1 s per 100 kB.
  const res = await fetchWithTimeout(
    url,
    { method: 'PUT', headers: { 'content-type': contentType, 'x-upsert': 'true' }, body: bytes },
    putTimeoutMs(bytes.byteLength),
  );
  if (!res.ok) throw new HttpError(`PUT ${file} failed: HTTP ${res.status}`, res.status);
}

/**
 * A skin id listed twice in one skins.json. `ingest-skins` upserts on
 * (ship_id, skin_id), and Postgres refuses an upsert that touches one row
 * twice — the whole ship failed with `commit_failed` (LIVE 4.10.3: 11 ships,
 * every run, so the hulls part never settled). Extracts made before the
 * paint-merge fix carry such pairs: two liveries that took one icon row, so
 * neither name is known to belong to that icon. Both are left out; an entry
 * that carries the hull model is kept (the first such), since dropping it
 * would take the ship's 3D model with it.
 */
export function dropDuplicateSkins<T extends { id: string; model?: string | null }>(
  skins: T[],
): { skins: T[]; dropped: { id: string; count: number }[] } {
  const count = new Map<string, number>();
  for (const s of skins) count.set(s.id, (count.get(s.id) ?? 0) + 1);
  const keep = new Map<string, T>();
  for (const s of skins) {
    if ((count.get(s.id) ?? 0) > 1 && s.model && !keep.has(s.id)) keep.set(s.id, s);
  }
  const out = skins.filter((s) => (count.get(s.id) ?? 0) === 1 || keep.get(s.id) === s);
  const dropped = [...count].filter(([, n]) => n > 1).map(([id, n]) => ({ id, count: n }));
  return { skins: out, dropped };
}

function readCatalog(dir: string): SkinCatalog | null {
  try {
    return JSON.parse(readFileSync(resolve(dir, 'skins.json'), 'utf-8')) as SkinCatalog;
  } catch {
    return null;
  }
}

/** The build tried to make a hull and could not (a ship without materials has no error). */
function hullLost(cat: SkinCatalog | null): boolean {
  return !!cat?.skins?.some((s) => s.error) && !cat.skins.some((s) => s.model);
}

/** `code: server message`, so main.log names the cause and not only the code. */
function describeReply(r: IngestReply): string {
  const message = r.json['message'];
  return typeof message === 'string' && message ? `${r.error}: ${message}` : String(r.error);
}

/** {@link uploadSkins} for the IPC boundary: a pause or a discard is an answer of its own, never an empty list. */
export async function uploadSkinsOutcome(
  accessToken: SkinToken,
  ships: { shipId: string; dir: string }[],
  onLog: LogFn,
  hooks: Omit<SkinUploadHooks, 'onPackagesDone'> = {},
): Promise<SkinUploadOutcome<SkinUploadResult>> {
  const packages: StandalonePackageTally[] = [];
  try {
    const results = await uploadSkins(accessToken, ships, onLog, {
      ...hooks,
      onPackagesDone: (tally) => packages.push(tally),
    });
    return { interrupted: null, results, packages };
  } catch (err) {
    if (!isInterrupt(err)) throw err;
    return { interrupted: err instanceof PausedError ? 'paused' : 'cancelled' };
  }
}

/** Upload every exported ship (one <out>/<ship_id> dir each) to Supabase. */
export async function uploadSkins(
  accessToken: SkinToken,
  ships: { shipId: string; dir: string }[],
  onLog: LogFn,
  hooks: SkinUploadHooks = {},
): Promise<SkinUploadResult[]> {
  const out: SkinUploadResult[] = [];
  // Parts shared across ships are PUT once per run: `type:sha` keys known stored.
  const knownObjects = new Set<string>();
  const server = { noStorage: false };
  let packageGate = false;
  /** Ships' 3D package, after the hull is in storage. Never throws except pause. */
  const uploadShipPackage = async (shipId: string, dir: string): Promise<PackageUploadResult | undefined> => {
    if (packageGate || !existsSync(resolve(dir, 'package.json'))) return undefined;
    // Without its hull the package would replace a complete one.
    if (hullLost(readCatalog(dir))) return undefined;
    const r = await uploadPackage(
      { kind: 'ship', dir, outRoot: exportRootOf(dir), shipId },
      {
        call: (body) => callIngest(getToken, body),
        onLog,
        control: hooks.control,
        known: knownObjects,
        server,
      },
    );
    if (r.gate) packageGate = true;
    return r;
  };
  // Blueprints are drawn from the hull on disk, so ships already live get theirs too.
  let blueprintStop = false;
  const bp = { sent: 0, live: 0, failed: 0 };
  const uploadShipBlueprint = async (
    shipId: string,
    dir: string,
    force: boolean,
  ): Promise<BlueprintUploadResult | undefined> => {
    if (blueprintStop) return undefined;
    const r = await uploadBlueprint({ shipId, dir, force }, { call: (body) => callIngest(getToken, body), onLog });
    if (r.gate || r.unsupported) blueprintStop = true;
    if (!r.ok) bp.failed++;
    else if (r.skipped === 'live') bp.live++;
    else if (!r.skipped) bp.sent++;
    return r;
  };
  // Resolved per call so a multi-hour run refreshes the JWT instead of reusing
  // the one captured at stage start.
  const getToken = typeof accessToken === 'function' ? accessToken : (): string => accessToken;
  /** Best-effort ship marker: worst case the ship is reconsidered next run. */
  const markShipped = (marker: string, note: string): void => {
    try {
      writeFileSync(marker, note);
    } catch {
      /* marker is best-effort */
    }
  };
  let processed = 0;
  // The exporter's shared/scratch folders (`_parts`, `_interiors`, �) are not ships.
  for (const { shipId, dir } of ships.filter((x) => isShipFolder(x.shipId))) {
    try {
      // Safe boundary between ships — a pause here costs nothing to replay.
      hooks.control?.checkpoint();
      await hooks.pace?.();
      // Upload-cache: a ship uploaded in a prior run carries a .uploaded marker
      // next to its assets — skip the (potentially multi-GB) re-PUT + re-commit.
      // The marker alone decides: a rebuild removes it, while the job's own list
      // of done ships still names the ship and would hide the new hull.
      const marker = resolve(dir, '.uploaded');
      if (existsSync(marker)) {
        onLog(`${shipId}: already uploaded — skipping`, 'info');
        out.push({
          ok: true, ship_id: shipId, uploaded: 0, committed: 0, cached: true,
          // The marker is written before the package upload: a package that failed once is retried here
          // (uploadShipPackage has its own marker check).
          package: await uploadShipPackage(shipId, dir),
          blueprint: await uploadShipBlueprint(shipId, dir, false),
        });
        continue;
      }
      const catPath = resolve(dir, 'skins.json');
      if (!existsSync(catPath)) {
        onLog(`${shipId}: skins.json missing in ${dir}`, 'error');
        out.push({ ok: false, ship_id: shipId, error: 'skins.json missing', damaged: true });
        continue;
      }
      const cat = await local(() => JSON.parse(readFileSync(catPath, 'utf-8')) as SkinCatalog);
      // The hull glb hangs off one entry; every other paint ships its store
      // icon only. An entry with neither has nothing to show.
      // The tools could not make the hull: only the icons go up, and only to a
      // function that leaves the live model alone. One that does not know
      // `keep_model` would take it away, so there the ship is left as it is.
      const keepModel = hullLost(cat);
      const { skins: built, dropped } = dropDuplicateSkins(cat.skins.filter((s) => s.model || s.icon));
      if (dropped.length) {
        onLog(
          `${shipId}: skins.json lists ${dropped.map((d) => `${d.id} ×${d.count}`).join(', ')} — ` +
            'duplicate entries left out (two liveries under one id; the next extract names them apart)',
          'warn',
        );
      }

      // A ship whose every skin failed to produce a glb has nothing to ship.
      // Asking `ingest-skins` to sign an empty object list is a 400, which used
      // to be recorded as a failed ship — silently, since only the success path
      // logged. On a whole-catalog run that turned the normal case (most
      // manifest entries never yield a model) into hundreds of phantom errors.
      if (built.length === 0) {
        markShipped(marker, `${cat.ship} no models`);
        hooks.onShipDone?.(shipId);
        onLog(`${shipId}: neither a hull nor a paint icon was built — nothing to upload`, 'info');
        out.push({ ok: true, ship_id: shipId, uploaded: 0, committed: 0, empty: true });
        continue;
      }

      // 1. ask the function for signed upload URLs
      const objects: { skin_id: string; ext: 'glb' | 'webp'; sha256?: string }[] = [];
      const shas = new Map<string, string>();
      for (const s of built) {
        if (s.model) {
          const file = resolve(dir, s.model);
          const sha = await local(() => sha256Of(file));
          shas.set(s.id, sha);
          objects.push({ skin_id: s.id, ext: 'glb', sha256: sha });
        }
        if (s.icon) objects.push({ skin_id: s.id, ext: 'webp' });
      }
      const signed = await callIngestRetrying(getToken, { action: 'sign', ship_id: cat.ship, objects, ...(keepModel ? { keep_model: true } : {}) }, hooks.sleep);
      if (!signed.ok && isSkinGateCode(signed.error)) {
        const code = signed.error;
        onLog(
          `R2 cost gate closed (${code}) — stopping the 3D model upload; ${ships.length - processed - 1} ship(s) not attempted`,
          'error',
        );
        out.push({ ok: false, ship_id: shipId, error: code, gate: code });
        break;
      }
      if (!signed.ok) {
        onLog(`${shipId}: sign failed — ${describeReply(signed)}`, 'error');
        out.push({ ok: false, ship_id: shipId, error: signed.error, ...refusalOf(signed) });
        continue;
      }
      if (keepModel && signed.json['keep_model'] !== true) {
        onLog(`${shipId}: no hull, and the server cannot keep the live one yet — nothing sent`, 'warn');
        out.push({ ok: true, ship_id: shipId, uploaded: 0, committed: 0, empty: true });
        continue;
      }
      const uploads = (signed.json['uploads'] as SignedUpload[] | undefined) ?? [];
      const byPath = new Map(uploads.map((u) => [u.path, u]));

      // 2. PUT each object straight to storage
      let n = 0;
      let shared = 0;
      for (const s of built) {
        // Pause between assets keeps a multi-GB ship responsive. Resume replays
        // the whole ship (the marker is only written after `commit`), which is
        // safe: every PUT is an upsert.
        hooks.control?.checkpoint();
        await hooks.pace?.();
        if (s.model) {
          const u = byPath.get(`_hulls/${shas.get(s.id)}.glb`) ?? byPath.get(`${cat.ship}/${s.id}.glb`);
          if (u?.exists) {
            shared++; // identical hull already stored for another variant
          } else {
            await putSigned(u, resolve(dir, s.model), 'model/gltf-binary');
            n++;
          }
        }
        if (s.icon) {
          await putSigned(byPath.get(`${cat.ship}/${s.id}.webp`), resolve(dir, s.icon), 'image/webp');
          n++;
        }
      }

      // 3. commit catalog rows (paths are re-derived server-side)
      const skins = built.map((s) => ({
        skin_id: s.id,
        name: s.name,
        description: s.description ?? '',
        source: s.source ?? 'store',
        name_verified: !!s.name_verified,
        has_model: !!s.model,
        has_icon: !!s.icon,
        model_bytes: s.model_mb ? Math.round(s.model_mb * 1e6) : null,
        ...(s.model && shas.has(s.id) ? { model_sha256: shas.get(s.id) } : {}),
      }));
      const committed = await callIngestRetrying(getToken, { action: 'commit', ship_id: cat.ship, skins, ...(keepModel ? { keep_model: true } : {}) }, hooks.sleep);
      if (!committed.ok) {
        onLog(`${shipId}: commit failed after ${n} object(s) — ${describeReply(committed)}`, 'error');
        out.push({ ok: false, ship_id: shipId, uploaded: n, error: committed.error, ...refusalOf(committed) });
        continue;
      }
      const count = (committed.json['count'] as number | undefined) ?? skins.length;
      // Mark shipped so a re-run's upload-cache skips this ship.
      markShipped(marker, `${cat.ship} ${count} rows`);
      hooks.onShipDone?.(shipId);
      onLog(
        `${shipId}: uploaded ${n} objects${shared ? `, reused ${shared} shared 3D model(s)` : ''}, committed ${count} rows`,
        'info',
      );
      out.push({
        ok: true, ship_id: shipId, uploaded: n, committed: count,
        package: await uploadShipPackage(shipId, dir),
        blueprint: await uploadShipBlueprint(cat.ship, dir, true),
      });
    } catch (err) {
      // Pause/cancel is control flow — unwind to the caller instead of being
      // recorded as a per-ship upload failure.
      if (isInterrupt(err)) throw err;
      onLog(`${shipId}: ${(err as Error).message}`, 'error');
      out.push({ ok: false, ship_id: shipId, error: (err as Error).message, ...refusalOf(err), ...damageOf(err) });
    } finally {
      // Every exit path counts — a run where most ships are skipped must still
      // move the bar, otherwise "no visible progress" reads as "hung".
      hooks.onProgress?.(++processed, ships.length, shipId);
    }
  }
  if (bp.sent + bp.live + bp.failed > 0) {
    const failed = bp.failed ? `, ${bp.failed} failed` : '';
    onLog(`Blueprints: ${bp.sent} uploaded, ${bp.live} already live${failed}`, bp.failed ? 'warn' : 'info');
  }
  // FPS weapon (`<out>/_fps/<className>/`) and vehicle item (`<out>/_items/<className>/`)
  // packages share the export root with the ships and ride the same run; they need no hull.
  const root = hooks.exportRoot ?? (ships[0] && exportRootOf(ships[0].dir));
  if (!packageGate && root) {
    for (const [kind, sub, label] of [
      ['fps_weapon', '_fps', 'FPS weapon'],
      ['item', '_items', 'Item'],
      ['armor', '_armor', 'Armor'],
    ] as const) {
      const kindDir = resolve(root, sub);
      const classes = existsSync(kindDir)
        ? readdirSync(kindDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
        : [];
      let ok = 0;
      let doneCount = 0;
      // Named by the build as not built already; counting them here would double them.
      let incomplete = 0;
      let gate: SkinGateCode | undefined;
      let noStorage = false;
      const lost = { refused: [] as string[], damaged: [] as string[], waiting: [] as string[] };
      if (classes.length) hooks.onPackageProgress?.(kind, 0, classes.length, '');
      // Sequential, one package took ~4–5 s of round trips — 4435 armor
      // packages were ~5 h. A few at a time; the gate stops the remaining ones.
      await mapLimit(classes, PACKAGE_CONCURRENCY, async (className) => {
        if (gate) return;
        hooks.control?.checkpoint();
        const r = await uploadPackage(
          { kind, dir: resolve(kindDir, className), outRoot: root },
          { call: (body) => callIngest(getToken, body), onLog, control: hooks.control, known: knownObjects, server },
        );
        if (r.incomplete) incomplete++;
        else if (r.ok) ok++;
        if (r.gate) gate = r.gate;
        else if (!r.ok) lost[r.refused ? 'refused' : r.damaged ? 'damaged' : 'waiting'].push(className);
        if (r.error === NO_STORAGE) noStorage = true;
        hooks.onPackageProgress?.(kind, ++doneCount, classes.length, className);
      });
      if (classes.length) onLog(`${label} packages: ${ok}/${classes.length} live`, ok === classes.length ? 'info' : 'warn');
      if (classes.length) hooks.onPackagesDone?.({ kind, total: classes.length - incomplete, live: ok, ...(gate ? { gate } : {}), ...lost, ...(noStorage ? { noStorage } : {}) });
      if (gate) break;
    }
  }
  return out;
}
