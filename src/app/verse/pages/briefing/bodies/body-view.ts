/**
 * What a body's canvas looks like on screen when something else than its layout changes
 * that: the stage planets fly into the hub heads with a CSS `transform: scale()` (briefing-dock),
 * which neither `clientWidth` nor a ResizeObserver sees. Without this hint a planet scaled to a
 * quarter of its size kept its full backing store, and one that had landed and been hidden
 * (`visibility: hidden`, also invisible to an IntersectionObserver) kept drawing it 15 times a
 * second (admin feedback #502). Free of the engine, so the dock imports no WebGL code.
 */

/**
 * Backing-store scales a body steps through, √2 apart: each step halves the pixels the
 * shader computes and the compositor carries, and few enough that a flight crosses ~5 of them.
 */
export const BODY_LOD_STEPS: readonly number[] = [1, 0.7071, 0.5, 0.3536, 0.25, 0.1768, 0.125];

/**
 * A step down only once the on-screen scale lies this far below it: scrolling to and fro
 * across a step never switches back and forth on every frame.
 */
export const BODY_LOD_DOWN = 0.9;

/** The smallest step that still covers `scale` (1 for anything at or above full size). */
function fit(scale: number): number {
  let f = 1;
  for (const s of BODY_LOD_STEPS) if (s >= scale) f = s;
  return f;
}

/**
 * The backing-store scale for a body shown at `scale` of its layout size, coming from `current`.
 * Never below 1:1 on screen: a body that grows past its step goes up at once; one that shrinks
 * goes down only with {@link BODY_LOD_DOWN} of margin (hysteresis).
 */
export function bodyLod(scale: number, current: number): number {
  if (!(scale > 0) || scale >= 1) return 1;
  if (scale > current) return fit(scale);
  const down = fit(scale / BODY_LOD_DOWN);
  return down < current ? down : current;
}

type ViewHandler = (scale: number, shown: boolean) => void;

const handlers = new WeakMap<Element, ViewHandler>();

/** The body engine listens for hints on `canvas` (null removes it). */
export function onBodyView(canvas: Element, fn: ViewHandler | null): void {
  if (fn) handlers.set(canvas, fn);
  else handlers.delete(canvas);
}

/**
 * Tells the engine drawing into `canvas` how it shows: `scale` of its layout size on screen
 * (a transform the layout does not know), `shown` false while it is hidden though still laid
 * out. Cheap enough for every scroll frame: the engine acts only when a step changes.
 */
export function bodyView(canvas: Element, scale: number, shown = true): void {
  handlers.get(canvas)?.(scale, shown);
}
