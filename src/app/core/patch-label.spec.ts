import { patchLabel, releaseLabel } from './patch-label';

describe('patch labels', () => {
  it('writes the patch as x.y, whatever precision is stored', () => {
    expect(['5.0.0', '4.10.3', '4.10', '5.0.0-LIVE.13486822', ' 4.9.1 '].map(patchLabel)).toEqual(['5.0', '4.10', '4.10', '5.0', '4.9']);
  });

  it('writes a single release as x.y.z and drops only a trailing zero', () => {
    expect(['5.0.0', '4.10.3', '4.10', '4.10.0', '4.10.2-PTU.9000'].map(releaseLabel)).toEqual(['5.0', '4.10.3', '4.10', '4.10', '4.10.2']);
  });

  it('leaves anything that is no version alone', () => {
    expect(patchLabel('unknown')).toBe('unknown');
    expect(patchLabel(null)).toBe('');
    expect(releaseLabel(undefined)).toBe('');
    expect(patchLabel('12.23.2026')).toBe('12.23.2026');
  });
});
