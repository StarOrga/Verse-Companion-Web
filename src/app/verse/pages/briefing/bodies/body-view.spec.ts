import { BODY_LOD_DOWN, BODY_LOD_STEPS, bodyLod, bodyView, onBodyView } from './body-view';
import { FRAME_SLOW_MAX, frameEvery } from './body-gl';

describe('bodyLod (backing store for a body a transform shrinks, #502)', () => {
  it('stays at full size at or above full scale and for nonsense', () => {
    expect(bodyLod(1, 1)).toBe(1);
    expect(bodyLod(1.06, 0.25)).toBe(1);
    expect(bodyLod(0, 0.5)).toBe(1);
    expect(bodyLod(Number.NaN, 0.5)).toBe(1);
  });

  it('never draws below 1:1 on screen', () => {
    let cur = 1;
    for (let k = 1; k >= 0.1; k -= 0.01) {
      cur = bodyLod(k, cur);
      expect(cur).toBeGreaterThanOrEqual(k);
    }
    for (let k = 0.1; k <= 1; k += 0.01) {
      cur = bodyLod(k, cur);
      expect(cur).toBeGreaterThanOrEqual(k);
    }
  });

  it('steps down only with margin, so a scale hovering at a step does not flip', () => {
    const step = BODY_LOD_STEPS[2]; // 0.5
    expect(bodyLod(step * 0.98, 1)).toBe(BODY_LOD_STEPS[1]);
    const at = bodyLod(step * BODY_LOD_DOWN * 0.99, 1);
    expect(at).toBe(step);
    // Wobbling just below and above the step's down threshold keeps it.
    expect(bodyLod(step * 0.95, at)).toBe(step);
    expect(bodyLod(step * 0.99, at)).toBe(step);
    // Above it goes up at once.
    expect(bodyLod(step * 1.01, at)).toBe(BODY_LOD_STEPS[1]);
  });

  it('switches only a few times over a whole flight', () => {
    let cur = 1;
    let switches = 0;
    for (let i = 0; i <= 600; i++) {
      const next = bodyLod(1 - (i / 600) * 0.8, cur);
      if (next !== cur) switches++;
      cur = next;
    }
    expect(switches).toBeLessThanOrEqual(BODY_LOD_STEPS.length);
    expect(cur).toBeLessThan(0.5);
  });

  it('hands hints to the canvas listener only while one is registered', () => {
    const canvas = document.createElement('canvas');
    const seen: [number, boolean][] = [];
    bodyView(canvas, 0.5);
    onBodyView(canvas, (k, shown) => seen.push([k, shown]));
    bodyView(canvas, 0.5);
    bodyView(canvas, 0.2, false);
    onBodyView(canvas, null);
    bodyView(canvas, 1);
    expect(seen).toEqual([[0.5, true], [0.2, false]]);
  });
});

describe('frameEvery (frame rate of a body the dock flies small, #502)', () => {
  const full = frameEvery(1);

  it('draws a full-size body, and anything unknown, at the full rate', () => {
    expect(full).toBeCloseTo(1000 / 15, 5);
    expect(frameEvery(0)).toBe(full);
    expect(frameEvery(Number.NaN)).toBe(full);
    expect(frameEvery(1.2)).toBe(full);
  });

  it('keeps the on-screen step: half the size, half the frames', () => {
    for (const lod of BODY_LOD_STEPS) {
      // Surface pixels moved per frame, relative to a full-size body's step.
      const step = lod * (frameEvery(lod) / full);
      expect(step).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(frameEvery(0.5)).toBeCloseTo(2 * full, 5);
  });

  it('never drops below a few frames a second', () => {
    expect(frameEvery(0.01)).toBeCloseTo(FRAME_SLOW_MAX * full, 5);
  });
});
