/**
 * Turntable of the landing hologram (admin feedback #492): the hull turns
 * about its axis; a pointer over it holds the turn, a drag turns (and tilts)
 * it by hand, and once the pointer is gone the hand-made offset springs back
 * to the rest pose while the turn speeds up again — both at once, so the hull
 * moves as it did when the page loaded.
 *
 * Pure state, mutated in place: the frame loop steps it 60–120 times a second
 * and must not allocate.
 */
export interface HoloSpinState {
  /** Angle of the axis turn (rad, kept in [0, 2π)). */
  base: number;
  /** Speed of the axis turn (rad/s). */
  speed: number;
  /** Hand-made turn on top of the axis turn (rad) and its spring velocity. */
  yaw: number;
  yawVel: number;
  /** Hand-made tilt (rad, + = seen from higher up) and its spring velocity. */
  pitch: number;
  pitchVel: number;
}

const DEG = Math.PI / 180;

export const HOLO_SPIN = {
  /** Axis turn at full speed: the 14°/s model-viewer turned with before. */
  speed: 14 * DEG,
  /** Time constant of the speed-up after a release (s). */
  rampUp: 0.7,
  /** Time constant of the slow-down under the pointer (s): a soft stop, not a jump. */
  rampDown: 0.22,
  /** Natural frequency of the critically damped spring that carries the hand-made offset home (rad/s). */
  spring: 3.6,
  /** Largest hand-made tilt either way (rad). */
  pitchMax: 25 * DEG,
  /** Longest frame step the loop integrates (s): a stalled tab never fires a jump. */
  maxStep: 0.1,
  /** Below these the offset counts as home (rad, rad/s). */
  rest: 0.0005,
} as const;

export function createSpin(): HoloSpinState {
  return { base: 0, speed: 0, yaw: 0, yawVel: 0, pitch: 0, pitchVel: 0 };
}

/**
 * Hand-made turn by `dYaw` and tilt by `dPitch` (rad). Each drag step resets
 * the spring velocity, so a release starts the way home from a standstill.
 */
export function dragSpin(s: HoloSpinState, dYaw: number, dPitch: number): void {
  s.yaw += dYaw;
  s.pitch = clamp(s.pitch + dPitch, -HOLO_SPIN.pitchMax, HOLO_SPIN.pitchMax);
  s.yawVel = 0;
  s.pitchVel = 0;
}

/**
 * The pointer let go of the hull: the hand-made turn is folded into one turn
 * either way, so the way home never unwinds the extra turns a long drag made
 * (the shown angle stays the same, modulo 2π).
 */
export function releaseSpin(s: HoloSpinState): void {
  s.yaw = wrapPi(s.yaw);
}

/**
 * One frame of `dt` seconds. `held`: the pointer is over or drags the hull —
 * the turn slows to a stop and the offset stays where the hand put it.
 * `spin`: the axis turn may run (model loaded, start delay over, no reduced
 * motion). `snap`: reduced motion — the offset goes home at once instead of
 * springing.
 */
export function stepSpin(s: HoloSpinState, dt: number, held: boolean, spin: boolean, snap = false): void {
  const t = Math.min(HOLO_SPIN.maxStep, Math.max(0, dt));
  if (t === 0) return;
  const target = held || !spin ? 0 : HOLO_SPIN.speed;
  const tau = target > s.speed ? HOLO_SPIN.rampUp : HOLO_SPIN.rampDown;
  s.speed += (target - s.speed) * (1 - Math.exp(-t / tau));
  if (Math.abs(s.speed - target) < 1e-5) s.speed = target;
  s.base = (s.base + s.speed * t) % (2 * Math.PI);
  if (held) return;
  if (snap) {
    s.yaw = s.yawVel = s.pitch = s.pitchVel = 0;
    return;
  }
  // Critically damped spring (exact step): x(t) = (x0 + (v0 + ω·x0)·t)·e^(−ωt).
  const w = HOLO_SPIN.spring;
  const e = Math.exp(-w * t);
  const yawK = s.yawVel + w * s.yaw;
  const pitchK = s.pitchVel + w * s.pitch;
  const yaw = (s.yaw + yawK * t) * e;
  const pitch = (s.pitch + pitchK * t) * e;
  s.yawVel = (yawK - w * (s.yaw + yawK * t)) * e;
  s.pitchVel = (pitchK - w * (s.pitch + pitchK * t)) * e;
  s.yaw = yaw;
  s.pitch = pitch;
  if (spinHome(s)) s.yaw = s.yawVel = s.pitch = s.pitchVel = 0;
}

/** The hand-made offset is home (or never left). */
export function spinHome(s: HoloSpinState): boolean {
  const r = HOLO_SPIN.rest;
  return Math.abs(s.yaw) < r && Math.abs(s.pitch) < r && Math.abs(s.yawVel) < r && Math.abs(s.pitchVel) < r;
}

/** Turn the hull shows (rad): the axis turn plus the hand-made one. */
export function spinYaw(s: HoloSpinState): number {
  return s.base + s.yaw;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** `v` folded into (−π, π]. */
export function wrapPi(v: number): number {
  const tau = 2 * Math.PI;
  const r = (((v + Math.PI) % tau) + tau) % tau;
  return r === 0 ? Math.PI : r - Math.PI;
}
