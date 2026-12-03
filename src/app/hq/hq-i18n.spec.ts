import de from '../../../public/i18n/de.json';
import en from '../../../public/i18n/en.json';

interface Tree {
  [key: string]: string | Tree;
}

/** Every string leaf under `node` as `[dotted.key, value]`. */
function leaves(node: Tree, prefix: string): [string, string][] {
  return Object.entries(node).flatMap(([k, v]) =>
    typeof v === 'string' ? [[`${prefix}.${k}`, v] as [string, string]] : leaves(v, `${prefix}.${k}`),
  );
}

/**
 * HQ wording (concept 2026-10-30 §2.2): these words never appear in the German `hq.*` strings. "Operation" left the
 * list with concept 20261117-1110-pfad-stationen (E1: "Operation" is now the visible word for a Nachschub).
 */
const BANNED = ['gedeckt', 'Auftrag', 'Schritt-Modus'];

describe('hq.* wording', () => {
  const deHq = leaves((de as unknown as { hq: Tree }).hq, 'hq');

  it('has German hq strings to check', () => {
    expect(deHq.length).toBeGreaterThan(40);
  });

  it('German hq.* strings never use the banned words', () => {
    const hits = deHq.filter(([, v]) => BANNED.some((w) => v.toLowerCase().includes(w.toLowerCase())));
    expect(hits).toEqual([]);
  });

  it('every German hq.pages/rail/start/first/step key exists in English too (and vice versa)', () => {
    const scope = (tree: Tree) =>
      leaves((tree as unknown as { hq: Tree }).hq, 'hq')
        .map(([k]) => k)
        .filter((k) => /^hq\.(pages|rail|start|first|step)\./.test(k))
        .sort();
    expect(scope(en as unknown as Tree)).toEqual(scope(de as unknown as Tree));
  });

  it('names the five pages and the eight step verbs', () => {
    const hq = (de as unknown as { hq: { pages: Tree; step: { kind: Tree } } }).hq;
    expect(Object.keys(hq.pages)).toEqual(expect.arrayContaining(['start', 'planen', 'jetzt', 'inventar', 'statistik']));
    expect(Object.keys(hq.step.kind).sort()).toEqual(['buy', 'craft', 'event', 'mine', 'mission', 'pickup', 'refine', 'transport']);
  });

  it('the retired Start tiles, tab row and app pill left no strings behind', () => {
    for (const tree of [de, en]) {
      const hq = (tree as unknown as { hq: Record<string, Tree> }).hq;
      expect(hq['nav']).toBeUndefined();
      expect(hq['ticker']).toBeUndefined();
      expect(Object.keys(hq['appStatus'])).toEqual(['state']);
      expect(Object.keys(hq['start'])).toEqual(['title', 'loading', 'retry', 'bestand', 'planen', 'next', 'storage', 'plan', 'insights']);
    }
  });
});
