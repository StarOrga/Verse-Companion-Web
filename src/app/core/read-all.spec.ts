import { READ_ALL_MAX_PAGES, READ_ALL_PAGE, readAll } from './read-all';

describe('readAll', () => {
  const table = (n: number) => Array.from({ length: n }, (_, i) => i);

  it('reads past the 1000-row cap of one response, once per row', async () => {
    const rows = table(2 * READ_ALL_PAGE + 7);
    const asked: [number, number][] = [];
    const got = await readAll<number>(async (from, to) => (asked.push([from, to]), { data: rows.slice(from, to + 1), error: null }));
    expect(got).toEqual(rows);
    expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('asks once for a short list and takes a null answer as empty', async () => {
    let calls = 0;
    expect(await readAll(async () => (calls++, { data: null, error: null }))).toEqual([]);
    expect(calls).toBe(1);
  });

  it('throws on a failed later page instead of returning the first ones', async () => {
    const page = async (from: number) => (from ? { data: null, error: new Error('boom') } : { data: table(READ_ALL_PAGE), error: null });
    await expect(readAll(page)).rejects.toThrow('boom');
  });

  it('throws at the page guard', async () => {
    let calls = 0;
    await expect(readAll(async () => (calls++, { data: table(READ_ALL_PAGE), error: null }))).rejects.toThrow('page guard');
    expect(calls).toBe(READ_ALL_MAX_PAGES);
  });
});
