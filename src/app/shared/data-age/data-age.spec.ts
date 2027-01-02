import { dataAgeLevel, gameVersionAt, gameVersionLabel, isUnverified, oldestPatch, oldestStand, patchTimelineOf, relativeAge, relativeAgeText } from './data-age';

const NOW = Date.parse('2027-01-02T12:00:00Z');
const MIN = 60_000;
const H = 60 * MIN;
const D = 24 * H;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('data age rule (docs/features/data-age.md)', () => {
  it('older from one day, old from seven days, nothing for an unknown time', () => {
    expect(dataAgeLevel(ago(D - 1), NOW)).toBe('fresh');
    expect(dataAgeLevel(ago(D), NOW)).toBe('older');
    expect(dataAgeLevel(ago(7 * D - 1), NOW)).toBe('older');
    expect(dataAgeLevel(ago(7 * D), NOW)).toBe('old');
    expect(dataAgeLevel(null, NOW)).toBeNull();
    expect(dataAgeLevel('soon', NOW)).toBeNull();
  });

  it('counts minutes, hours up to two days, then days; a time ahead of the clock is now', () => {
    expect(relativeAge(ago(20_000), NOW)).toEqual({ unit: 'now' });
    expect(relativeAge(ago(-5 * MIN), NOW)).toEqual({ unit: 'now' });
    expect(relativeAge(ago(59 * MIN), NOW)).toEqual({ unit: 'minute', value: 59 });
    expect(relativeAge(ago(47 * H), NOW)).toEqual({ unit: 'hour', value: 47 });
    expect(relativeAge(ago(48 * H), NOW)).toEqual({ unit: 'day', value: 2 });
    expect(relativeAge(undefined, NOW)).toBeNull();
  });

  it('reads in the language of the app without a text of its own', () => {
    expect(relativeAgeText({ unit: 'hour', value: 3 }, 'de-DE')).toBe('vor 3 Std.');
    expect(relativeAgeText({ unit: 'day', value: 41 }, 'de-DE')).toBe('vor 41 Tagen');
    expect(relativeAgeText({ unit: 'now' }, 'de-DE')).toBe('jetzt');
    expect(relativeAgeText({ unit: 'minute', value: 5 }, 'en-GB')).toContain('5 min');
    expect(relativeAgeText(null, 'de-DE')).toBe('–');
  });

  it('a patch reads x.y; no patch is no label', () => {
    expect(gameVersionLabel('5.0.0-LIVE.13486822')).toBe('5.0');
    expect(gameVersionLabel('4.10.3')).toBe('4.10');
    expect(gameVersionLabel('latest')).toBeNull();
    expect(gameVersionLabel(null)).toBeNull();
  });

  it('unverified only when both patches are known and the live one is newer', () => {
    expect(isUnverified('4.10.3', '5.0')).toBe(true);
    expect(isUnverified('4.9', '4.10')).toBe(true);
    expect(isUnverified('5.0', '5.0.1')).toBe(false);
    expect(isUnverified('5.1', '5.0')).toBe(false);
    expect(isUnverified(null, '5.0')).toBe(false);
    expect(isUnverified('4.9', null)).toBe(false);
  });

  it('a value made of several shows its oldest part', () => {
    const a = { at: ago(D) };
    const b = { at: ago(3 * D) };
    expect(oldestStand([a, null, b, { at: null }])).toBe(b);
    expect(oldestStand([null, { at: null }])).toBeNull();
    expect(oldestPatch(['5.0.0', '4.10', null, '4.9.1', ''])).toBe('4.9');
    expect(oldestPatch([null, ''])).toBeNull();
  });
});

describe('which patch was live at a moment', () => {
  const row = (patch_line: string, live_at: string, slug: string) => ({ patch_line, live_at, notes_slug: `star-citizen-alpha-${slug}-live-release-notes` });
  const timeline = patchTimelineOf(
    [
      row('4.10', '2026-11-12T15:00:00Z', '4-10-3'),
      row('5.0', '2026-12-18T19:54:45Z', '5-0'),
      row('4.9', '2026-07-15T18:00:00Z', '4-9'),
      { patch_line: 'x', live_at: '2026-01-01T00:00:00Z', notes_slug: null },
      { patch_line: '4.8', live_at: null, notes_slug: null },
    ],
    NOW,
  );

  it('keeps usable rows, newest first', () => {
    expect(timeline.patches.map((p) => [p.line, p.first])).toEqual([['5.0', true], ['4.10', false], ['4.9', true]]);
  });

  it('after the newest release: the current patch', () => {
    expect(gameVersionAt('2027-01-01T00:00:00Z', timeline)).toBe('5.0');
    expect(gameVersionAt('2026-12-18T19:54:45Z', timeline)).toBe('5.0');
  });

  it('before it: the patch before, because 5.0 is dated by its first release', () => {
    expect(gameVersionAt('2026-12-01T00:00:00Z', timeline)).toBe('4.10');
  });

  it('before a line dated by a point release the start is unknown, so nothing is claimed', () => {
    expect(gameVersionAt('2026-10-01T00:00:00Z', timeline)).toBeNull();
    expect(gameVersionAt('2026-01-01T00:00:00Z', timeline)).toBeNull();
  });

  it('a report from long after the table was read may belong to a patch it does not know', () => {
    expect(gameVersionAt(new Date(NOW + H).toISOString(), timeline)).toBe('5.0');
    expect(gameVersionAt(new Date(NOW + 2 * D).toISOString(), timeline)).toBeNull();
    expect(gameVersionAt('2027-01-01T00:00:00Z', null)).toBeNull();
  });
});
