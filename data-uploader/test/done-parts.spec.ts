import { describe, it, expect } from 'vitest';
import { skippedRecordsText, donePartTiles, emptyDoneParts, type DoneParts } from '../src/lib/done-parts.js';
import de from '../src/i18n/de.json';
import en from '../src/i18n/en.json';

const tStub = (key: string): string => key;

describe('donePartTiles', () => {
  it('leaves out parts the run did not touch', () => {
    expect(donePartTiles(emptyDoneParts(), tStub)).toEqual([]);
  });

  it('shows the counts in screen order: silhouettes, then 3D models', () => {
    const parts: DoneParts = { models: { kind: 'count', n: 251 }, silhouettes: { kind: 'count', n: 1234 } };
    const tiles = donePartTiles(parts, tStub, 'en');
    expect(tiles.map((x) => [x.key, x.value, x.tone])).toEqual([
      ['silhouettes', '1,234', 'ok'],
      ['models', '251', 'ok'],
    ]);
  });

  it('never shows a zero: a zero count reads as missing with a warning', () => {
    const tiles = donePartTiles({ silhouettes: { kind: 'count', n: 0 }, models: null }, tStub);
    expect(tiles[0]).toMatchObject({ value: 'done.part.missing', tone: 'warn', warn: 'done.part.noneWarn' });
  });

  it('a missing part carries the run warning', () => {
    const tiles = donePartTiles({ silhouettes: null, models: { kind: 'missing', warn: 'Tools failed: offline' } }, tStub);
    expect(tiles).toEqual([
      { key: 'models', label: 'done.part.models', value: 'done.part.missing', warn: 'Tools failed: offline', tone: 'warn' },
    ]);
  });

  it('a count with a warning keeps the number and the warning', () => {
    const tiles = donePartTiles({ silhouettes: null, models: { kind: 'count', n: 12, warn: '2 failed' } }, tStub);
    expect(tiles[0]).toMatchObject({ value: '12', warn: '2 failed', tone: 'warn' });
  });

  it('skipped and resumed parts say so instead of a number', () => {
    const tiles = donePartTiles({ silhouettes: { kind: 'skipped' }, models: { kind: 'done' } }, tStub);
    expect(tiles.map((x) => [x.value, x.tone])).toEqual([
      ['done.part.skipped', 'muted'],
      ['done.part.done', 'ok'],
    ]);
  });

  it('every key it uses exists in de and en', () => {
    for (const table of [de, en] as Array<Record<string, unknown>>) {
      const part = (table['done'] as Record<string, unknown>)['part'] as Record<string, string>;
      for (const k of ['silhouettes', 'models', 'missing', 'noneWarn', 'done', 'skipped']) {
        expect(typeof part[k]).toBe('string');
      }
    }
  });
});

describe('skippedRecordsText', () => {
  it('names the count of unreadable records and is silent without one', () => {
    const echo = (key: string, params?: Record<string, string | number>) => `${key}:${params?.['n']}`;
    expect(skippedRecordsText(2, echo)).toBe('run.skippedRecords:2');
    expect(skippedRecordsText(0, echo)).toBe('');
    expect(skippedRecordsText(undefined, echo)).toBe('');
  });
});
