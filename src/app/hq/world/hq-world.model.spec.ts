import { DEEP_SPACE, WORLD_LOOKS, spotOf, worldOf, worldStops } from './hq-world.model';
import { WORLD_STEPS, isSoftwareRenderer, projectSpot, viewToBody } from './hq-world.engine';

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
    for (const id of Object.keys(WORLD_LOOKS)) expect(worldStops(id).mid).toContain('rgb');
  });

  it('a place always lies on the same spot, and that spot in view is in front', () => {
    const s = spotOf('Area18');
    expect(spotOf('area 18')).toEqual(s);
    const rad = Math.PI / 180;
    const mark = projectSpot(s, viewToBody(s.lon * rad, s.lat * rad), { x: 0.5, y: 0.5, r: 0.4 }, 100);
    expect(mark.front).toBe(true);
    expect(mark.x).toBeCloseTo(50, 0);
  });

  it('a slow device loses pixels before frames', () => {
    const scales = WORLD_STEPS.map((s) => s.scale);
    expect(scales).toEqual([...scales].sort((a, b) => b - a));
    expect(WORLD_STEPS[1].frameMs).toBe(WORLD_STEPS[0].frameMs);
  });

  it('a renderer on the processor is told from a graphics card', () => {
    expect(['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'llvmpipe (LLVM 15)', 'Microsoft Basic Render Driver'].every(isSoftwareRenderer)).toBe(true);
    expect(['ANGLE (NVIDIA GeForce RTX 3070)', 'Apple GPU', 'Adreno (TM) 740', null].some(isSoftwareRenderer)).toBe(false);
  });
});
