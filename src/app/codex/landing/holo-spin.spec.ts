import { HOLO_SPIN, createSpin, dragSpin, releaseSpin, spinHome, spinYaw, stepSpin, wrapPi } from './holo-spin';

/** Steps the state for `seconds` at 60 fps. */
function run(s: ReturnType<typeof createSpin>, seconds: number, held: boolean, spin = true, snap = false): void {
  for (let t = 0; t < seconds; t += 1 / 60) stepSpin(s, 1 / 60, held, spin, snap);
}

describe('holo spin (admin feedback #492)', () => {
  it('speeds up softly to the turntable speed and turns about the axis', () => {
    const s = createSpin();
    stepSpin(s, 1 / 60, false, true);
    expect(s.speed).toBeGreaterThan(0);
    expect(s.speed).toBeLessThan(HOLO_SPIN.speed * 0.1);
    run(s, 10, false);
    expect(s.speed).toBe(HOLO_SPIN.speed);
    expect(s.base).toBeGreaterThan(0);
  });

  it('does not turn while the spin is not allowed (loading, reduced motion)', () => {
    const s = createSpin();
    run(s, 2, false, false);
    expect(s.speed).toBe(0);
    expect(spinYaw(s)).toBe(0);
  });

  it('a pointer over the hull slows the turn to a stop without a jump', () => {
    const s = createSpin();
    run(s, 6, false);
    const before = s.speed;
    stepSpin(s, 1 / 60, true, true);
    expect(s.speed).toBeLessThan(before);
    expect(s.speed).toBeGreaterThan(before * 0.8);
    run(s, 3, true);
    expect(s.speed).toBe(0);
    const yaw = spinYaw(s);
    run(s, 1, true);
    expect(spinYaw(s)).toBe(yaw);
  });

  it('a drag turns and tilts by hand; held, the offset stays where the hand left it', () => {
    const s = createSpin();
    dragSpin(s, 0.8, 0.1);
    run(s, 1, true);
    expect(s.yaw).toBe(0.8);
    expect(s.pitch).toBe(0.1);
  });

  it('the tilt is capped', () => {
    const s = createSpin();
    dragSpin(s, 0, 10);
    expect(s.pitch).toBe(HOLO_SPIN.pitchMax);
    dragSpin(s, 0, -20);
    expect(s.pitch).toBe(-HOLO_SPIN.pitchMax);
  });

  it('released, the offset springs home gently and without overshoot while the turn speeds up again', () => {
    const s = createSpin();
    dragSpin(s, 1, 0.2);
    releaseSpin(s);
    stepSpin(s, 1 / 60, false, true);
    // A soft start: the first frame barely moves (zero start velocity).
    expect(s.yaw).toBeGreaterThan(0.99);
    let last = s.yaw;
    for (let i = 0; i < 240; i++) {
      stepSpin(s, 1 / 60, false, true);
      expect(s.yaw).toBeLessThanOrEqual(last);
      expect(s.yaw).toBeGreaterThanOrEqual(0);
      expect(s.pitch).toBeGreaterThanOrEqual(0);
      last = s.yaw;
    }
    expect(spinHome(s)).toBe(true);
    expect(s.yaw).toBe(0);
    expect(s.pitch).toBe(0);
    expect(s.speed).toBeGreaterThan(HOLO_SPIN.speed * 0.9);
  });

  it('a release never unwinds the extra turns of a long drag', () => {
    const s = createSpin();
    dragSpin(s, 3 * 2 * Math.PI + 0.5, 0);
    const shown = spinYaw(s);
    releaseSpin(s);
    expect(s.yaw).toBeCloseTo(0.5, 9);
    expect(Math.cos(spinYaw(s))).toBeCloseTo(Math.cos(shown), 9);
    expect(Math.sin(spinYaw(s))).toBeCloseTo(Math.sin(shown), 9);
  });

  it('reduced motion: the offset goes home at once', () => {
    const s = createSpin();
    dragSpin(s, 1, 0.2);
    stepSpin(s, 1 / 60, false, false, true);
    expect(s.yaw).toBe(0);
    expect(s.pitch).toBe(0);
    expect(s.speed).toBe(0);
  });

  it('a stalled frame integrates at most the maximum step', () => {
    const a = createSpin();
    const b = createSpin();
    dragSpin(a, 1, 0);
    dragSpin(b, 1, 0);
    stepSpin(a, 5, false, true);
    stepSpin(b, HOLO_SPIN.maxStep, false, true);
    expect(a.yaw).toBe(b.yaw);
    expect(a.base).toBe(b.base);
  });

  it('wrapPi folds into (−π, π]', () => {
    expect(wrapPi(0)).toBe(0);
    expect(wrapPi(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapPi(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapPi(3 * Math.PI + 0.25)).toBeCloseTo(-Math.PI + 0.25, 9);
    expect(wrapPi(-0.25)).toBeCloseTo(-0.25, 12);
  });
});
