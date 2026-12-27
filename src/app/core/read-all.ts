/** PostgREST answers at most this many rows per request (project `max_rows`) and cuts the rest without an error. */
export const READ_ALL_PAGE = 1000;
/** Safety stop. Hitting it is an error, never an answer that is silently short. */
export const READ_ALL_MAX_PAGES = 50;

type PageQuery = (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>;

/**
 * Every row of a list that can grow past one response. `page` runs the query with `.range(from, to)` and must
 * order by a unique key, or two pages can repeat one row and skip another. A failed page throws.
 */
export async function readAll<T>(page: PageQuery): Promise<T[]> {
  const out: T[] = [];
  for (let n = 0; n < READ_ALL_MAX_PAGES; n++) {
    const { data, error } = await page(n * READ_ALL_PAGE, (n + 1) * READ_ALL_PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < READ_ALL_PAGE) return out;
  }
  throw new Error('read exceeds the page guard');
}
