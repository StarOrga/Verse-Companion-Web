import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { setRootVar } from './root-var';

/** What lies left / right of the UI's monitor inside the window, CSS px. Both 0 = one monitor. */
export interface SpanInsets {
  readonly l: number;
  readonly r: number;
}

/** The numbers {@link spanInsets} works on: the window and the monitor most of it lies on. */
export interface SpanInput {
  readonly innerWidth: number;
  readonly outerWidth: number;
  readonly screenX: number;
  /** `screen.availLeft` (not in the standard, but in every current browser). */
  readonly availLeft: number;
  readonly availWidth: number;
}

export const NO_SPAN: SpanInsets = { l: 0, r: 0 };
/** A maximised window is a few px wider than its monitor (Windows' hidden frame): that is not a span. */
const SLACK = 48;
/** The UI's monitor must hold at least this much of the window, or the page stays centred in the window. */
const MIN_PX = 720;
/** Browser zoom steps (Chromium, Firefox). `innerWidth` counts zoomed px, `screen` and `outerWidth` do not. */
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.33, 1.5, 1.7, 1.75, 2, 2.4, 2.5, 3, 4, 5];

/** The browser zoom from the two window widths; what fits no step (a side panel) counts as 100 %. */
export function windowZoom(innerWidth: number, outerWidth: number): number {
  if (!(innerWidth > 0) || !(outerWidth > 0)) return 1;
  const ratio = outerWidth / innerWidth;
  const hit = ZOOMS.reduce((a, b) => (Math.abs(b - ratio) < Math.abs(a - ratio) ? b : a));
  return Math.abs(hit - ratio) / hit < 0.015 ? hit : 1;
}

/**
 * The insets that keep the UI on one monitor while ONE window spans several side by side. The browser
 * names only the monitor that holds most of the window (`screen`), and that is all this needs: its edges
 * inside the window are the bezels. A single ultrawide monitor is one `screen` and never spans.
 */
export function spanInsets(v: SpanInput): SpanInsets {
  const zoom = windowZoom(v.innerWidth, v.outerWidth);
  const width = v.innerWidth * zoom;
  if (!(v.availWidth > 0) || !(width > v.availWidth + SLACK)) return NO_SPAN;
  const left = v.screenX + Math.max(0, v.outerWidth - width) / 2;
  const l = Math.min(width, Math.max(0, v.availLeft - left));
  const r = Math.min(width, Math.max(0, left + width - (v.availLeft + v.availWidth)));
  if ((width - l - r) / zoom < MIN_PX) return NO_SPAN;
  return { l: Math.round(l / zoom), r: Math.round(r / zoom) };
}

/** Moving a window fires no event: while it spans, its place is read this often. */
const WATCH_MS = 1000;

/**
 * Sets `--sc-span-l` / `--sc-span-r` and `data-sc-span` on <html> ("WIDE WINDOWS" in styles.scss).
 * Started by AppComponent, so its `resize` listener runs before those that measure the page.
 */
@Injectable({ providedIn: 'root' })
export class ScreenSpanService {
  private readonly doc = inject(DOCUMENT);
  private readonly zone = inject(NgZone);
  readonly insets = signal<SpanInsets>(NO_SPAN);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const win = this.doc.defaultView;
    if (!win) return;
    const onResize = (): void => void this.read();
    this.zone.runOutsideAngular(() => win.addEventListener('resize', onResize, { capture: true }));
    inject(DestroyRef).onDestroy(() => {
      win.removeEventListener('resize', onResize, { capture: true });
      this.watch(false);
      this.apply(NO_SPAN);
    });
    this.read();
  }

  /** Reads the window's place; true when the insets changed. */
  read(): boolean {
    const win = this.doc.defaultView;
    if (!win?.screen) return false;
    const next = spanInsets({
      innerWidth: win.innerWidth,
      outerWidth: win.outerWidth,
      screenX: win.screenX,
      availLeft: (win.screen as Screen & { availLeft?: number }).availLeft ?? 0,
      availWidth: win.screen.availWidth,
    });
    const prev = this.insets();
    if (next.l === prev.l && next.r === prev.r) return false;
    this.apply(next);
    return true;
  }

  private apply(next: SpanInsets): void {
    this.insets.set(next);
    const on = next.l > 0 || next.r > 0;
    setRootVar('--sc-span-l', `${next.l}px`);
    setRootVar('--sc-span-r', `${next.r}px`);
    this.doc.documentElement.toggleAttribute('data-sc-span', on);
    this.watch(on);
  }

  private watch(on: boolean): void {
    if (!on) {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
      return;
    }
    if (this.timer !== null) return;
    this.timer = this.zone.runOutsideAngular(() =>
      // Everything that measures the page listens to `resize`: a moved bezel is one for them.
      setInterval(() => this.read() && this.doc.defaultView?.dispatchEvent(new Event('resize')), WATCH_MS),
    );
  }
}
