/** How long the star chart sinks back into the scene once its page is gone, ms. */
export const CHART_HANDOVER_MS = 500;

/** The shell's background layer; outside of it (shell off) there is nothing to hand over to. */
const SCENE_HOST = '.sc-shell-scene';

/**
 * The star chart's way out of the HQ (#571). The router takes the HQ page away in one frame, which cut the chart off in
 * the middle of the camera's flight. So its canvas moves into the scene layer as the navigation starts, in the very same
 * place on screen, and once the page is gone it shrinks and fades there while the camera zooms out under it.
 * Opacity and transform only, on the canvas' last picture: no frame is drawn for it.
 */
export class ChartHandover {
  private constructor(private readonly host: HTMLElement, private readonly canvas: HTMLCanvasElement) {}

  /** Null when there is nothing on screen to hand over. */
  static begin(host: HTMLElement, canvas: HTMLCanvasElement): ChartHandover | null {
    const scene = host.ownerDocument.querySelector<HTMLElement>(SCENE_HOST);
    const opacity = getComputedStyle(canvas).opacity;
    const box = canvas.getBoundingClientRect();
    if (!scene || !(Number(opacity) > 0.01) || !box.width || !box.height) return null;
    const mask = getComputedStyle(host).maskImage;
    Object.assign(canvas.style, {
      position: 'absolute', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
      opacity, transition: 'none', maskImage: mask,
    });
    scene.append(canvas);
    return new ChartHandover(host, canvas);
  }

  /** The navigation did not happen: the canvas goes back under its page. */
  cancel(): void {
    this.canvas.removeAttribute('style');
    this.host.append(this.canvas);
  }

  /** The page is gone: fade out with the camera's way out, then `done` (frees the engine). */
  finish(done: () => void): void {
    const end = (): void => {
      this.canvas.remove();
      done();
    };
    const from = this.canvas.style.opacity;
    const fade = this.canvas.animate(
      [{ opacity: from, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.8)' }],
      { duration: CHART_HANDOVER_MS, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' },
    );
    fade.finished.then(end, end);
  }
}
