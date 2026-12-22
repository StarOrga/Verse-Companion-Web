import { splitSpotPath } from './spot-path';

describe('splitSpotPath (#530)', () => {
  it('keeps a one-segment label as the head', () => {
    expect(splitSpotPath('Element „Verse-Briefing“')).toEqual({ head: 'Element „Verse-Briefing“', middle: '', tail: '' });
  });

  it('splits two segments into head and tail without a middle', () => {
    expect(splitSpotPath('Verse › Button „Stanton“')).toEqual({ head: 'Verse', middle: '', tail: 'Button „Stanton“' });
  });

  it('joins everything between first and last as the middle', () => {
    expect(splitSpotPath('Klassische Ansicht: Loadout › Bewaffnung › Slot 2 › Button „Laser-Repeater S3“')).toEqual({
      head: 'Klassische Ansicht: Loadout',
      middle: 'Bewaffnung › Slot 2',
      tail: 'Button „Laser-Repeater S3“',
    });
  });

  it('does not split on a separator inside a quoted name (de, en, plain)', () => {
    expect(splitSpotPath('Kopfzeile › Button „A › B“')).toEqual({ head: 'Kopfzeile', middle: '', tail: 'Button „A › B“' });
    expect(splitSpotPath('Header › Button “A › B”')).toEqual({ head: 'Header', middle: '', tail: 'Button “A › B”' });
    expect(splitSpotPath('Header › Button "A › B"')).toEqual({ head: 'Header', middle: '', tail: 'Button "A › B"' });
  });

  it('returns an empty head for an empty label', () => {
    expect(splitSpotPath('  ')).toEqual({ head: '', middle: '', tail: '' });
  });
});
