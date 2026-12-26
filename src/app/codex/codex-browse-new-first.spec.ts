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

  it('keeps to the active name restriction', async () => {
    expect((await all(server(names), { classNameIn: ['a', 'f'] }, ['f', 'g'], 3)).flat()).toEqual(['f', 'a']);
  });
});
