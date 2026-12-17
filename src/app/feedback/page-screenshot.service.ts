import { Injectable, signal } from '@angular/core';
import { logWarn } from '../core/log';

/**
 * Attribute marking a subtree that must NOT appear in a page screenshot.
 *
 * The whole point of the capture is "the page I am looking at, as a reference
 * for my report" — the feedback launcher and its panel are the one thing that
 * is on screen *because* the user is writing the report, so they are cut out.
 * Both FABs carry it on their host, and the CDK overlay container (lightboxes,
 * menus opened from the panel) is filtered by class below.
 */
export const CAPTURE_HIDE_ATTR = 'data-sc-capture-hide';

/** Longest edge of the raw capture before the composer re-encodes it. */
const MAX_EDGE = 2200;
/** Hard stop so a stuck font/image fetch can never wedge the composer. */
const CAPTURE_TIMEOUT_MS = 20000;
/**
 * One remote asset (image, font) may take this long. Well under the hard stop,
 * so one slow fetch costs its own picture, never the whole shot (#488: the
 * library's default per-asset wait equalled the hard stop).
 */
const ASSET_TIMEOUT_MS = 6000;
/** A transparent pixel: the light retry's stand-in for every remote image. */
const BLANK_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Shape of the lazily imported `modern-screenshot` entry point we use. */
type DomToCanvas = (node: Node, options: Record<string, unknown>) => Promise<HTMLCanvasElement>;

/**
 * "Screenshot of this page" for the feedback composers (admin feedback
 * 312a4acc).
 *
 * WHY DOM-TO-CANVAS AND NOT `getDisplayMedia`: the screen-capture API forces an
 * OS-level picker ("which window do you want to share?") on every single shot,
 * needs a user gesture chain that survives an await, and — decisively — is not
 * implemented by mobile browsers at all. This app is used on phones, so a route
 * that silently has no mobile story is not a route. Rendering the DOM into a
 * canvas works identically everywhere, needs no permission prompt, and lets us
 * *omit* the feedback UI instead of asking the user to close it first.
 *
 * The cost is fidelity: a DOM rasteriser is not a compositor. Cross-origin
 * images that refuse CORS come out blank (RSI's media CDN does allow it, so the
 * news/Starscape artwork inlines fine once its `<picture>` sources are dropped
 * — see `isPictureSource`), `<canvas>`/WebGL content (the 3D ship
 * view) renders as its backing bitmap at best, and CSS the library does not
 * understand degrades. That is an acceptable trade for a reference image.
 *
 * BUNDLE COST: `modern-screenshot` (~45 KB min, no runtime dependencies) is
 * pulled in through a dynamic `import()`, so it lands in its own lazy chunk and
 * costs the initial bundle nothing. Nobody who never presses the button ever
 * downloads it.
 *
 * VIEWPORT, NOT FULL PAGE: the capture is what the user can actually see. The
 * clone is laid out at full document size and translated by the scroll offset,
 * and `position: fixed` chrome — which a static clone would otherwise pin to
 * the top of the *document* — is shifted back by the same offset in
 * `onCloneEachNode`, so the app header/nav land where they are on screen.
 */
@Injectable({ providedIn: 'root' })
export class PageScreenshotService {
  /** True while a capture is running — the button shows it and stays disabled. */
  private readonly _busy = signal(false);
  readonly busy = this._busy.asReadonly();

  /**
   * Rasterise the current viewport into a PNG file.
   *
   * The result is handed to the composer's ordinary attachment path, so from
   * here on a screenshot is indistinguishable from a dropped or pasted image:
   * same compression, same thumbnail, same remove badge, same upload.
   *
   * Throws on failure so the caller can show the shared image error instead of
   * silently attaching nothing.
   */
  async capture(): Promise<File> {
    if (this._busy()) throw new Error('capture already running');
    this._busy.set(true);
    try {
      let canvas: HTMLCanvasElement;
      try {
        canvas = await this.race(this.render(false), CAPTURE_TIMEOUT_MS);
      } catch (err) {
        // #488: the full shot failed (timeout, an asset that broke the render). The visible page
        // is still worth a picture: once more without remote images and web fonts, which is
        // what can hang or throw — layout, colours and text stay.
        logWarn('page-screenshot', 'full capture failed, retrying light', err);
        canvas = await this.race(this.render(true), CAPTURE_TIMEOUT_MS);
      }
      const blob = await this.toBlob(canvas);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      return new File([blob], `screenshot-${stamp}.png`, { type: 'image/png' });
    } finally {
      this._busy.set(false);
    }
  }

  private async render(light: boolean): Promise<HTMLCanvasElement> {
    const { domToCanvas } = (await import('modern-screenshot')) as unknown as {
      domToCanvas: DomToCanvas;
    };

    const win = window;
    const doc = document;
    const scrollX = win.scrollX;
    const scrollY = win.scrollY;
    const width = Math.max(1, Math.round(win.innerWidth));
    const height = Math.max(1, Math.round(win.innerHeight));
    // Cap the raster so a 3x-DPR phone does not produce a 20 MP canvas that the
    // composer then throws away anyway when it re-encodes to 1600px.
    const scale = Math.min(win.devicePixelRatio || 1, MAX_EDGE / Math.max(width, height), 2);
    const slice = inputSlicer();
    const offscreen = offscreenTest(doc, width, height);

    return domToCanvas(doc.body, {
      width,
      height,
      scale: Math.max(1, scale),
      backgroundColor: this.pageBackground(),
      style: {
        // Slide the document under the fixed-size capture window instead of
        // rendering the whole page and cropping it afterwards.
        transform: `translate(${-scrollX}px, ${-scrollY}px)`,
        transformOrigin: 'top left',
        // `width`/`height` above are forced onto the clone as the capture
        // window; without this a `overflow: hidden` body would clip everything
        // below the fold out of its own screenshot.
        overflow: 'visible',
      },
      filter: (node: Node) => !isHidden(node) && !isPictureSource(node) && !offscreen(node.parentElement),
      // #488: every element's computed style carries all of the app's inherited custom properties
      // (several hundred tokens), and the library copied each of them onto each cloned node — on
      // /codex that was ~14 ms per element and the shot never finished in time. The standard
      // properties already hold the resolved values, so only those are read.
      includeStyleProperties: standardProperties(win),
      // The clone walks every element and reads its computed style — on a big
      // page that is one long task of a second or more, and the text box the
      // user is typing into froze with it (#463). The library awaits this hook
      // per element, so handing the thread back every few milliseconds slices
      // that task and keystrokes land in between.
      onCloneEachNode: (cloned: Node) => {
        shiftFixed(cloned, scrollX, scrollY);
        return slice();
      },
      timeout: ASSET_TIMEOUT_MS,
      ...(light ? { font: false, fetch: { placeholderImage: BLANK_PIXEL }, fetchFn: async () => BLANK_PIXEL } : {}),
      // A font that will not load must not hold the shot hostage; the text
      // still renders, just in the fallback face.
      progress: null,
    });
  }

  /** Page background, so transparent areas do not come out black. */
  private pageBackground(): string {
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    if (bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)' && bodyBg !== 'transparent') return bodyBg;
    const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
    if (htmlBg && htmlBg !== 'rgba(0, 0, 0, 0)' && htmlBg !== 'transparent') return htmlBg;
    return '#0b0f14';
  }

  private toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('screenshot encoding failed'));
      }, 'image/png');
    });
  }

  private race<T>(work: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('screenshot timed out')), ms);
      work.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    });
  }
}

/**
 * Subtrees the screenshot leaves out: the feedback launcher/panel itself and
 * anything portalled into the CDK overlay container from it.
 */
export function isHidden(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return node.hasAttribute(CAPTURE_HIDE_ATTR) || node.classList.contains('cdk-overlay-container');
}

/**
 * `<source>` children of a `<picture>` — dropped so the inlined `<img>` wins.
 *
 * The rasteriser turns the `<img>` into a `data:` url (it can fetch the bytes,
 * the CDN allows CORS) but leaves a sibling `<source>` untouched, and a
 * `<source>` outranks the `<img>` it wraps. The clone is then rendered as a
 * standalone SVG image, a context that loads NO external resources — so the
 * winning remote `srcset` resolves to nothing and the tile comes out as a
 * broken-image glyph, which is exactly what the whole Starscape wall did
 * (admin feedback a00bd850).
 *
 * The media query is not a way out: inside that isolated image context the
 * viewport is narrow, so the app's phone-only `(max-width: 480px)` /
 * `(max-width: 900px)` sources match there even when the capture is 1600px
 * wide — verified against `modern-screenshot` directly, where an
 * `(min-width: 99999px)` source stayed inert and the phone one blanked the
 * image.
 *
 * Dropping the sources loses nothing: they only ever point at a smaller variant
 * of the same artwork, and the `<img>` fallback is the full-size one.
 */
export function isPictureSource(node: Node): boolean {
  return node instanceof HTMLSourceElement && node.parentElement?.tagName === 'PICTURE';
}

/**
 * Put a cloned `position: fixed` element back where it sits on screen.
 *
 * The clone carries its computed styles inline, and the capture root is
 * translated by the scroll offset — so a fixed element, whose containing block
 * in the clone is that translated root, would render `scrollY` pixels too high.
 * Adding the offset back cancels the translation exactly. `bottom`/`right` are
 * released because `top`/`left` plus the copied `width`/`height` already fully
 * constrain the box, and an over-constrained box drops one edge silently.
 */
export function shiftFixed(cloned: Node, scrollX: number, scrollY: number): void {
  if (!(cloned instanceof HTMLElement)) return;
  const style = cloned.style;
  if (style.position !== 'fixed') return;
  const top = Number.parseFloat(style.top);
  const left = Number.parseFloat(style.left);
  if (Number.isFinite(top)) {
    style.top = `${top + scrollY}px`;
    style.bottom = 'auto';
  }
  if (Number.isFinite(left)) {
    style.left = `${left + scrollX}px`;
    style.right = 'auto';
  }
}

/**
 * The standard CSS properties of this browser (no custom properties): what the
 * clone copies per node. Computed values already have every `var()` resolved,
 * so the hundreds of inherited `--sc-*` tokens add nothing but time (#488).
 */
export function standardProperties(win: Window): string[] {
  const all = win.getComputedStyle(win.document.documentElement);
  const names: string[] = [];
  for (let i = 0; i < all.length; i++) {
    const name = all.item(i);
    if (!name.startsWith('--')) names.push(name);
  }
  return names;
}

/**
 * A test for "this element lies wholly outside the capture window", for the
 * clone filter: the CHILDREN of such an element are left out (#488), the element
 * itself stays, so its box keeps its size (the computed height is copied) and
 * the visible part of the page keeps its place. Kept whole: elements without a
 * box (display: contents) and the ancestors of fixed or sticky elements, whose
 * children can stand in view while the ancestor does not. Results are cached;
 * the first call measures nothing until it is asked.
 */
export function offscreenTest(doc: Document, width: number, height: number): (el: Element | null) => boolean {
  const cache = new WeakMap<Element, boolean>();
  let pinned: WeakSet<Element> | null = null;
  const pinnedAncestors = (): WeakSet<Element> => {
    if (pinned) return pinned;
    pinned = new WeakSet<Element>();
    const view = doc.defaultView;
    if (!view) return pinned;
    for (const el of Array.from(doc.body.querySelectorAll('*'))) {
      const pos = view.getComputedStyle(el).position;
      if (pos !== 'fixed' && pos !== 'sticky') continue;
      for (let up = el.parentElement; up && !pinned.has(up); up = up.parentElement) pinned.add(up);
    }
    return pinned;
  };
  return (el) => {
    if (!el || el === doc.body || el === doc.documentElement) return false;
    const known = cache.get(el);
    if (known !== undefined) return known;
    const r = el.getBoundingClientRect();
    const out =
      (r.width > 0 || r.height > 0) &&
      (r.bottom < 0 || r.top > height || r.right < 0 || r.left > width) &&
      !pinnedAncestors().has(el);
    cache.set(el, out);
    return out;
  };
}

/** Hand the main thread back so pending input (keystrokes, clicks) runs first. */
export function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched && typeof sched.yield === 'function') return sched.yield();
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * A time slicer for long loops: returns nothing while the current slice is
 * short, and a promise that yields to the main thread once `sliceMs` has run,
 * so a loop that awaits it never holds the thread longer than one slice.
 */
export function inputSlicer(sliceMs = 8, now: () => number = () => performance.now()): () => Promise<void> | undefined {
  let start = now();
  return () => {
    if (now() - start < sliceMs) return undefined;
    return yieldToMain().then(() => {
      start = now();
    });
  };
}

/**
 * Resolves once the browser has painted the current frame and then found an
 * idle moment (or `timeout` ms passed): the bubble with its focused text box is
 * on screen before the screenshot starts (#463).
 */
export function afterPaintIdle(timeout = 600): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const idle = () => {
      const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof ric === 'function') ric(finish, { timeout });
      else setTimeout(finish, 50);
    };
    // rAF fires before the paint; the timeout after it lands past it. A hidden
    // tab runs no rAF, so a plain timeout stands in.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(idle, 0));
    else setTimeout(idle, 0);
    setTimeout(finish, timeout + 400);
  });
}
