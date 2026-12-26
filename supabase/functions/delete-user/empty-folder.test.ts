import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyFolder } from './empty-folder.ts';

/** Storage as Supabase answers it: one level per listing, folders without an id, `remove` ignores folders. */
function bucket(paths: string[]) {
  const files = new Set(paths);
  let calls = 0;
  return {
    files,
    calls: () => calls,
    list: async (path: string, { limit }: { limit: number }) => {
      calls++;
      const entries = new Map<string, string | null>();
      for (const f of files) {
        if (!f.startsWith(`${path}/`)) continue;
        const [name, ...rest] = f.slice(path.length + 1).split('/');
        entries.set(name, rest.length ? null : 'id');
      }
      return { data: [...entries].slice(0, limit).map(([name, id]) => ({ name, id })), error: null };
    },
    remove: async (gone: string[]) => {
      calls++;
      return { data: gone.filter((p) => files.delete(p)), error: null };
    },
  };
}

test('recordings in sub-folders are removed too, another account keeps its files', async () => {
  const b = bucket(['u1/a.vcrec', 'u1/2026/b.vcrec', 'u1/2026/12/c.vcrec', 'u1/2026/12/d.vcrec', 'u2/a.vcrec', 'u10/x.vcrec']);
  assert.equal(await emptyFolder(b, 'u1'), null);
  assert.deepEqual([...b.files], ['u2/a.vcrec', 'u10/x.vcrec']);
});

test('more than one page of files and of folders', async () => {
  const b = bucket([...Array.from({ length: 250 }, (_, i) => `u/f${i}`), ...Array.from({ length: 150 }, (_, i) => `u/d${i}/f`)]);
  assert.equal(await emptyFolder(b, 'u', 1000), null);
  assert.equal(b.files.size, 0);
});

test('an empty folder is done after one call', async () => {
  const b = bucket([]);
  assert.equal(await emptyFolder(b, 'u'), null);
  assert.equal(b.calls(), 1);
});

test('the number of calls is bounded, and a repeated run finishes the job', async () => {
  const b = bucket(Array.from({ length: 60 }, (_, i) => `u/d${i}/f`));
  let runs = 0;
  while (await emptyFolder(b, 'u', 50)) assert.ok(++runs < 10);
  assert.ok(runs > 0);
  assert.equal(b.files.size, 0);
});

test('a failing listing or removal is reported, never read as empty', async () => {
  const b = bucket(['u/a']);
  assert.equal(await emptyFolder({ ...b, list: async () => ({ data: null, error: { message: 'down' } }) }, 'u'), 'down');
  assert.equal(await emptyFolder({ ...b, remove: async () => ({ data: null, error: { message: 'no' } }) }, 'u'), 'no');
  assert.equal(await emptyFolder({ ...b, remove: async () => ({ data: [], error: null }) }, 'u'), 'nothing removed');
});
