// The working set of the wallpaper variant grouping, read in two steps so an
// idle crawl does not pay for the thumbnails.
//
// Why (Supabase egress, measured 2026-12-14): `maintainVariantGroups` runs on
// every crawl (cron at :11 and :41, 48 a day) and used to read the newest 120
// rows WITH `thumb`, a ~7 KB signature string per row: ~450 KB a crawl, about
// 22 MB of PostgREST egress a day, even though the regroup that needs the
// thumbnails almost never runs. Now the window is read without `thumb` (~30 KB),
// one tiny read says which of those rows still lack a signature, and the
// thumbnails are fetched only when a regroup is actually due.
//
// Pure apart from the injected client, so it runs under both `deno test` and
// `node --test` (see variant-window.test.ts).

/** Everything the signature backfill and the size repair need; no `thumb`. */
export const VARIANT_LIGHT_COLUMNS = 'image_id, source_url, preview_url, width, height, variant_group, variant_role';

/** One row of the grouping working set. */
export interface VariantRow {
  image_id: string;
  source_url: string;
  preview_url: string;
  /** Loaded only for a regroup (or set by the backfill); null until then. */
  thumb: string | null;
  /** The row has a stored signature (`thumb is not null` in the table). */
  signed: boolean;
  width: number | null;
  height: number | null;
  variant_group: string | null;
  variant_role: string;
}

type LightRow = Omit<VariantRow, 'thumb' | 'signed'>;

/**
 * The supabase-js client, or a fake of it in tests. Loosely typed on purpose:
 * this module chains select/order/limit/in/is and awaits `{ data, error }`.
 */
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface VariantClient { from(table: 'verse_wallpapers'): any }

/**
 * The newest `limit` rows without their thumbnails, each marked `signed` or not.
 * Returns an error message instead of rows when a read fails: the caller then
 * leaves every role as it is, exactly as the single-read version did.
 */
export async function loadVariantWindow(
  admin: VariantClient,
  limit: number,
): Promise<{ rows: VariantRow[] } | { error: string }> {
  const light = await admin
    .from('verse_wallpapers')
    .select(VARIANT_LIGHT_COLUMNS)
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('image_id', { ascending: false })
    .limit(limit);
  if (light.error) return { error: light.error.message };
  const base = (light.data ?? []) as LightRow[];
  if (base.length === 0) return { rows: [] };
  const unsigned = await admin
    .from('verse_wallpapers')
    .select('image_id')
    .in('image_id', base.map((r) => r.image_id))
    .is('thumb', null);
  if (unsigned.error) return { error: unsigned.error.message };
  const missing = new Set(((unsigned.data ?? []) as { image_id: string }[]).map((r) => r.image_id));
  return { rows: base.map((r) => ({ ...r, thumb: null, signed: !missing.has(r.image_id) })) };
}

/**
 * Fills `thumb` of every signed row that does not hold it yet (the backfill has
 * already set the ones it just signed). Returns false when the read fails or a
 * signed row came back without a thumbnail: a regroup over a half-loaded set
 * would demote real variants to `single`, so the caller skips it this crawl.
 */
export async function loadVariantThumbs(admin: VariantClient, rows: VariantRow[]): Promise<boolean> {
  const want = rows.filter((r) => r.signed && !r.thumb).map((r) => r.image_id);
  if (want.length === 0) return true;
  const got = await admin.from('verse_wallpapers').select('image_id, thumb').in('image_id', want);
  if (got.error) {
    console.error('maintainVariantGroups: thumbnail read failed:', got.error.message);
    return false;
  }
  const byId = new Map(((got.data ?? []) as { image_id: string; thumb: string | null }[]).map((r) => [r.image_id, r.thumb]));
  for (const row of rows) {
    if (row.signed && !row.thumb) row.thumb = byId.get(row.image_id) ?? null;
  }
  return rows.every((r) => !r.signed || !!r.thumb);
}
