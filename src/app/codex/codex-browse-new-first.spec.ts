import { LIST_START, ListPage, readListPage } from './codex-browse-new-first';
import type { CodexListFilters, CodexListResult, CodexListRow } from './codex.service';

/** A server list over `names` (alphabetical), as `listByKind` pages and filters it. */
function server(names: string[]) {
  return vi.fn(async (f: CodexListFilters): Promise<CodexListResult> => {
    const hits = names.filter((n) => !f.classNameIn || f.classNameIn.includes(n));
    return { rows: hits.slice(f.offset!, f.offset! + f.limit!).map((n) => ({ classNameSlug: n }) as CodexListRow), count: hits.length };
  });
}

async function all(list: ReturnType<typeof server>, filters: CodexListFilters, added: string[], size: number): Promise<string[][]> {
  const pages: string[][] = [];
  let page: ListPage | null = null;
  do {
    page = await readListPage(list, filters, added, page?.next ?? LIST_START, size);
    pages.push(page.rows.map((r) => r.classNameSlug));
  } while (pages.flat().length < page.count && pages.length < 20);
  return pages;
}

describe('readListPage', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

  it('without new entries: the plain list, one request per page', async () => {
    const list = server(names);
    expect(await all(list, {}, [], 3)).toEqual([['a', 'b', 'c'], ['d', 'e', 'f'], ['g']]);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('lists the new entries first in diff order, then the rest, each entry once', async () => {
    expect(await all(server(names), {}, ['g', 'b'], 3)).toEqual([['g', 'b', 'a', 'c'], ['d', 'e', 'f']]);
  });

  it('pages through more new entries than fit one page', async () => {
    const pages = await all(server(names), {}, ['b', 'd', 'e', 'f', 'g'], 2);
    expect(pages.flat()).toEqual(['b', 'd', 'e', 'f', 'g', 'a', 'c']);
  });

  it('reads no new entry twice, and misses none, when the search drops rows after the page was read', async () => {
    const added = ['a1', 'x1', 'x2', 'x3', 'a2', 'x4', 'a3'];
    // `listByKindFromDb`: a page of the raw rows, the search applied to it, `count` less what it dropped.
    const list = vi.fn(async (f: CodexListFilters): Promise<CodexListResult> => {
      const raw = f.classNameIn ? added : [...added, 'z1'];
      const page = raw.slice(f.offset!, f.offset! + f.limit!);
      const rows = page.filter((n) => !n.startsWith('x'));
      return {
        rows: rows.map((n) => ({ classNameSlug: n }) as CodexListRow),
        count: Math.max(rows.length, raw.length - (page.length - rows.length)),
      };
    });
    const pages: string[][] = [];
    let cursor = LIST_START;
    for (let i = 0; i < 5 && cursor.added !== null; i++) {
      const page = await readListPage(list, {}, added, cursor, 2);
      pages.push(page.rows.map((r) => r.classNameSlug));
      cursor = page.next;
    }
    expect(pages.flat().filter((n) => n !== 'z1')).toEqual(['a1', 'a2', 'a3']);
    const offsets = list.mock.calls.filter(([f]) => f.classNameIn).map(([f]) => f.offset);
    expect(offsets).toEqual([0, 2, 4, 6]);
  });

  it('keeps to the active name restriction', async () => {
    expect((await all(server(names), { classNameIn: ['a', 'f'] }, ['f', 'g'], 3)).flat()).toEqual(['f', 'a']);
  });
});
