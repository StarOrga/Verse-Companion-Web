// Content-addressed hulls (shared across ship variants).
//
// Many ship variants carry a byte-identical hull glb (8x DRAK_Cutlass_Black_*,
// 5x ANVL_Valkyrie_*). Instead of one copy per variant under
// `<ship_id>/<skin_id>.glb`, an uploader that sends the glb's SHA-256 gets ONE
// object at `_hulls/<sha256>.glb`, and every variant's `ship_skins.model_path`
// points at it. Pure helpers only — index.ts does the I/O.
//
// Rules the helpers encode:
//  * `_hulls/` can never be a ship folder: ship ids starting with `_` are
//    refused, so the per-ship prune (`<ship_id>/` prefix) never lists it.
//  * A shared object is never overwritten: if it already exists, sign returns
//    `exists: true` and no URL — content addressing makes the bytes final.
//  * A shared object is deleted only when NO ship_skins row references it any
//    more (reference check across ships, after this commit's own rows are in).
//  * A hull no row references yet is read back on commit and its SHA-256
//    checked against the path (and a size bound); a failing object is deleted.
//  * Legacy per-ship paths keep working: a client without `sha256`, or a
//    function without R2, falls back to `<ship_id>/<skin_id>.glb`.

export const HULLS_DIR = '_hulls/';
const SHA256 = /^[0-9a-f]{64}$/;

/** A lowercase hex SHA-256, or null for anything else (absent, wrong length, uppercase). */
export function hullSha(value: unknown): string | null {
  return typeof value === 'string' && SHA256.test(value) ? value : null;
}

/** Ship ids that would collide with a shared-object directory. */
export function isReservedShipId(shipId: string): boolean {
  return shipId.startsWith('_');
}

export function hullPath(sha: string): string {
  return `${HULLS_DIR}${sha}.glb`;
}

export function isHullPath(path: unknown): path is string {
  return typeof path === 'string' && /^_hulls\/[0-9a-f]{64}\.glb$/.test(path);
}

/** Storage path for a ship's model: shared when hashed + R2, else per ship. */
export function modelPathFor(
  shipId: string,
  skinId: string,
  sha: string | null,
  shared: boolean,
): string {
  return shared && sha ? hullPath(sha) : `${shipId}/${skinId}.glb`;
}

/**
 * Shared hulls this commit stopped referencing for this ship. Each is only a
 * deletion CANDIDATE — the caller must still check that no other row
 * references it before deleting.
 */
export function droppedHulls(previous: (string | null)[], keep: Set<string>): string[] {
  return [...new Set(previous.filter(isHullPath))].filter((p) => !keep.has(p));
}

/** Largest shared hull commit will read back and hash (geometry hulls are ~0.6 MB). */
export const MAX_HULL_BYTES = 20 * 1024 * 1024;

/** Lowercase hex SHA-256 (WebCrypto — same in Deno and Node). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The sha256 a well-formed shared path names, else null. */
export function shaOfHullPath(path: string): string | null {
  return isHullPath(path) ? path.slice(HULLS_DIR.length, HULLS_DIR.length + 64) : null;
}

/**
 * A shared hull no ship_skins row references yet was uploaded by THIS upload
 * (an already-referenced one was verified when it was first committed), so it
 * is the one to read back and hash — and no other ship depends on it if it fails.
 */
export function needsVerification(path: string, referencingRows: number | null): boolean {
  return isHullPath(path) && referencingRows === 0;
}

export type HullCheck = 'ok' | 'too_large' | 'hash_mismatch';

/** Size first (an oversized object is never read), then content vs. the path's hash. */
export async function checkHull(
  path: string,
  size: number,
  read: () => Promise<Uint8Array>,
): Promise<HullCheck> {
  if (!(size >= 0) || size > MAX_HULL_BYTES) return 'too_large';
  const bytes = await read();
  if (bytes.byteLength > MAX_HULL_BYTES) return 'too_large';
  return (await sha256Hex(bytes)) === shaOfHullPath(path) ? 'ok' : 'hash_mismatch';
}

/**
 * Skin ids a commit lists more than once, in first-seen order. One upsert
 * cannot touch a `(ship_id, skin_id)` row twice (Postgres 21000), so a
 * commit with a duplicate is refused up front with the ids named (#383).
 */
export function duplicateSkinIds(skinIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of skinIds) {
    if (seen.has(id)) dup.add(id);
    else seen.add(id);
  }
  return [...dup];
}

/** What a ship's rows say about its model and icon before a commit. */
export interface LiveSkinRow {
  skin_id: string;
  model_path: string | null;
  icon_path: string | null;
  model_bytes: number | null;
}

/**
 * `keep_model`: the uploader could not build the hull this time and sends the
 * paint icons only. A row keeps the model it has, and a live row with a model
 * stays although the commit does not list it (the hull's own paint often has no
 * icon). Returns the rows to upsert, those skin ids, and their object paths,
 * which no cleanup may touch.
 */
export function keepLiveModels<T extends { skin_id: string; model_path: string | null; model_bytes: number | null }>(
  rows: readonly T[],
  live: readonly LiveSkinRow[],
): { rows: T[]; ids: string[]; paths: string[] } {
  const withModel = new Map(live.filter((l) => l.model_path).map((l) => [l.skin_id, l]));
  const listed = new Set(rows.map((r) => r.skin_id));
  const unlisted = [...withModel.values()].filter((l) => !listed.has(l.skin_id));
  return {
    rows: rows.map((r) => {
      const had = withModel.get(r.skin_id);
      return had && !r.model_path ? { ...r, model_path: had.model_path, model_bytes: had.model_bytes } : r;
    }),
    ids: unlisted.map((l) => l.skin_id),
    paths: [...[...withModel.values()].map((l) => l.model_path), ...unlisted.map((l) => l.icon_path)].filter(
      (p): p is string => !!p,
    ),
  };
}
