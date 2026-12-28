import { DEEP_SPACE, WORLD_LOOKS, spotOf, worldOf, worldPoster } from './hq-world.model';

describe('HQ world model', () => {
  it('the innermost known name wins', () => {
    expect(worldOf('Stanton', 'Crusader', 'Daymar')).toBe('daymar');
    expect(worldOf('Stanton2')).toBe('crusader');
    expect(worldOf()).toBe(DEEP_SPACE);
    expect(worldOf(null, undefined, '')).toBe(DEEP_SPACE);
  });

  it('a landing zone or station shows the body it belongs to, also inside a longer name', () => {
    expect(['Lorville CBD', 'Everus Harbor', 'Area 18', 'Port Tressler', 'Orison', 'Levski'].map((n) => worldOf(n))).toEqual(['hurston', 'hurston', 'arccorp', 'microtech', 'crusader', 'delamar']);
    expect(worldOf('Stanton', 'Mein Schiff')).toBe(DEEP_SPACE);
  });

  it('every site and look names a body that exists', () => {
    for (const id of Object.keys(WORLD_LOOKS)) expect(worldPoster(id)).toContain('rgb');
  });

  it('a place always lies on the same spot', () => {
    const s = spotOf('Area18');
    expect(spotOf('area 18')).toEqual(s);
  });
});
