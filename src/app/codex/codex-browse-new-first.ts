import type { CodexListFilters, CodexListResult } from './codex.service';

/** Where the next page of a list starts. */
export interface ListCursor {
  /** Next offset into the entries the patch added; null once they are all listed. */
  readonly added: number | null;
  /** Next offset into the plain (alphabetical) list. */
  readonly rest: number;
}

export const LIST_START: ListCursor = { added: 0, rest: 0 };

export interface ListPage extends CodexListResult {
  /** The cursor of the page after this one. */
  readonly next: ListCursor;
}

/**
 * One page of the list. With `added` (the "New" sort: class names the patch added, in diff order)
 * those entries come first, read by name through the active filters, however far down the alphabet
 * they sit; the plain list follows without them. `count` is always the plain list's: the whole.
 * Without `added` it is that plain list, page by page.
 */
export async function readListPage(
  list: (filters: CodexListFilters) => Promise<CodexListResult>,
  filters: CodexListFilters,
  added: readonly string[],
  cursor: ListCursor,
  pageSize: number,
): Promise<ListPage> {
  const allowed = filters.classNameIn ? new Set(filters.classNameIn) : null;
  const names = allowed ? added.filter((n) => allowed.has(n)) : [...added];
  if (!names.length || cursor.added === null) return plainPage(list, filters, new Set(names), cursor.rest, pageSize);

  const freshPage = (offset: number): Promise<CodexListResult> => list({ ...filters, classNameIn: names, limit: pageSize, offset });
  let at = cursor.added;
  const [first, rest] = await Promise.all([freshPage(at), plainPage(list, filters, new Set(names), 0, pageSize)]);
  let fresh = first;
  // A search the database cannot run whole takes rows out after the page was read, and out of `count` as well: the
  // offset still moves by whole pages, and what is left is the count without the rows this page brought.
  const left = (): boolean => at + fresh.rows.length < fresh.count;
  while (!fresh.rows.length && left()) fresh = await freshPage((at += pageSize));
  const order = new Map(names.map((n, i) => [n, i]));
  const rank = (slug: string): number => order.get(slug) ?? names.length;
  const rows = [...fresh.rows].sort((a, b) => rank(a.classNameSlug) - rank(b.classNameSlug));
  if (left()) return { rows, count: rest.count, next: { added: at + pageSize, rest: 0 } };
  return { rows: [...rows, ...rest.rows], count: rest.count, next: rest.next };
}

/** A page of the plain list without `skip`; reads on when a page held nothing else. */
async function plainPage(
  list: (filters: CodexListFilters) => Promise<CodexListResult>,
  filters: CodexListFilters,
  skip: ReadonlySet<string>,
  offset: number,
  pageSize: number,
): Promise<ListPage> {
  for (let at = offset; ; at += pageSize) {
    const page = await list({ ...filters, limit: pageSize, offset: at });
    const rows = skip.size ? page.rows.filter((r) => !skip.has(r.classNameSlug)) : page.rows;
    const next = { added: null, rest: at + pageSize };
    if (rows.length || !page.rows.length || next.rest >= page.count) return { rows, count: page.count, next };
  }
}
