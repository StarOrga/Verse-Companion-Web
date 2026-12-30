import { describe, expect, it } from 'vitest';
import { readJsonFiles } from '../src/lib/read-json-files.js';

describe('readJsonFiles', () => {
  it('keeps the order, whatever finishes first, and never exceeds the limit', async () => {
    let open = 0;
    let most = 0;
    const names = Array.from({ length: 50 }, (_, i) => String(i));
    const rows = await readJsonFiles(
      names,
      async (n) => {
        most = Math.max(most, ++open);
        await new Promise((r) => setTimeout(r, (50 - Number(n)) % 5));
        open -= 1;
        return JSON.stringify({ n });
      },
      () => undefined,
      8,
    );
    expect(rows.map((r) => r['n'])).toEqual(names);
    expect(most).toBe(8);
  });

  it('reports a bad file and goes on', async () => {
    const skipped: string[] = [];
    const rows = await readJsonFiles(['a', 'b', 'c'], async (n) => (n === 'b' ? '{' : '{"ok":1}'), (n) => skipped.push(n));
    expect(rows).toHaveLength(2);
    expect(skipped).toEqual(['b']);
    expect(await readJsonFiles([], async () => '', () => undefined)).toEqual([]);
  });
});
