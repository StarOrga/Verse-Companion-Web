// news-cache.ts — turns the aggregated feed into public.news_cache rows.
// Pure logic (no Deno APIs) so it runs under `deno test` and Node 24's
// `node --test` with type stripping. The DB write itself lives in index.ts.
//
// The duplicate rule has two halves:
//   - in the database, the primary key (source, external_id) plus
//     `on conflict do update` (an upsert) — a re-fetched item refreshes its row;
//   - here, one row per key AND per url within a batch. Postgres rejects an
//     upsert that touches the same row twice ("ON CONFLICT DO UPDATE command
//     cannot affect row a second time"), and the same article must not reach
//     /v1/news twice under two ids.

/** /v1/news serves 90 days; older items are neither written nor kept. */
export const NEWS_CACHE_WINDOW_DAYS = 90;

/** The vocabulary of news_cache.source (and /v1/news ?source=). */
export type NewsCacheSource = 'comm-link' | 'spectrum' | 'youtube' | 'patch';

/** The feed fields this module reads. */
export interface NewsCacheInput {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  thumbnail?: string;
  source: string;
}

export interface NewsCacheRow {
  source: NewsCacheSource;
  external_id: string;
  title: string;
  url: string;
  thumbnail: string | null;
  published_at: string;
  fetched_at: string;
}

const SOURCE_MAP: Record<string, NewsCacheSource> = {
  'comm-link': 'comm-link',
  'patch-notes': 'patch',
  'spectrum': 'spectrum',
  'youtube': 'youtube',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A stable natural id. The comm-link fetcher falls back to a random UUID when
 * the upstream entry has no id; that would be a new row on every run, so the
 * canonical url stands in for it.
 */
function stableId(item: NewsCacheInput, url: string): string {
  const id = (item.id ?? '').trim();
  return id && !UUID_RE.test(id) ? id : url;
}

function canonicalUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Feed items → upsert rows. Drops the status channel, items without a usable
 * url, title or date, and items outside the window. Keeps the first row per
 * (source, external_id) and per url — the feed is sorted newest first.
 */
export function toNewsCacheRows(
  items: readonly NewsCacheInput[],
  now: number = Date.now(),
): NewsCacheRow[] {
  const cutoff = now - NEWS_CACHE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const fetchedAt = new Date(now).toISOString();
  const keys = new Set<string>();
  const urls = new Set<string>();
  const rows: NewsCacheRow[] = [];

  for (const item of items) {
    const source = SOURCE_MAP[item.source];
    if (!source) continue;
    const url = canonicalUrl(item.url ?? '');
    const title = (item.title ?? '').trim();
    const published = Date.parse(item.publishedAt ?? '');
    if (!url || !title || !Number.isFinite(published) || published < cutoff) continue;

    const externalId = stableId(item, url);
    const key = `${source}\u0000${externalId}`;
    if (keys.has(key) || urls.has(url)) continue;
    keys.add(key);
    urls.add(url);

    rows.push({
      source,
      external_id: externalId,
      title,
      url,
      thumbnail: item.thumbnail?.trim() || null,
      published_at: new Date(published).toISOString(),
      fetched_at: fetchedAt,
    });
  }
  return rows;
}
