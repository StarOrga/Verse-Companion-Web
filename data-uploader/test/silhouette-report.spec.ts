import { describe, expect, it } from 'vitest';
import { silhouetteReport } from '../src/lib/silhouette-report.js';

const t = (key: string): string => key;

describe('silhouetteReport', () => {
  it('says that ships have no hardpoint anchors, but does not take them for missing outlines', () => {
    const { lines, failed } = silhouetteReport({ written: 5, ships: 5, shipsWithoutAnchors: 2, failed: [] }, t);
    expect(lines).toContainEqual({ text: 'silhouettes.anchorCoverage', level: 'warn' });
    expect(failed).toEqual([]);
  });

  it('names the outlines that are missing', () => {
    const { lines, failed } = silhouetteReport({ written: 5, ships: 5, shipsWithoutAnchors: 0, failed: ['BIG'] }, t);
    expect(lines.map((l) => l.level)).toEqual(['ok', 'warn', 'ok']);
    expect(failed).toEqual(['BIG']);
  });

  it('has nothing to warn about without a result', () => {
    expect(silhouetteReport(undefined, t)).toEqual({ lines: [{ text: 'silhouettes.done', level: 'ok' }], failed: [] });
  });
});
