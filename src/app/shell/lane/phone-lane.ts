import { DestroyRef, Directive, ElementRef, Injectable, afterNextRender, afterRenderEffect, booleanAttribute, inject, input } from '@angular/core';
import { setRootVar } from '../../core/root-var';

/**
 * THE PHONE BOTTOM LANE: one stack of rows above the bottom edge, owned by the shell. From the bottom up:
 *
 *   shell      the docked fusion bar, the feedback launcher's disc at its end (the launcher's row)
 *   page       a page's own bottom bar (HQ pages, Translations sections, the Codex filter button)
 *   transient  a bar that comes and goes with a state (selection bar, compare tray, composer, notice)
 *   dial       the Tools dial, in the launcher's column
 *   toast      the toast stack
 *
 * A surface docks into `page` or `transient` (`scLane` / `dockInLane`); the shell measures what is docked
 * and publishes each row's height on <html>. The offsets every surface reads (`--sc-lane-page-bottom`,
 * `--sc-lane-transient-bottom`, `--sc-lane-top`, the dial's and the toasts' bottom) are derived from those
 * heights in ONE place, styles.scss "PHONE BOTTOM LANE": no page adds up bars on its own.
 */
export const LANE_ORDER = ['shell', 'page', 'transient', 'dial', 'toast'] as const;
export type LaneSlot = 'page' | 'transient';

/** Air between two rows of the lane (`--sc-space-2`). */
export const LANE_GAP_PX = 8;

/** What the lane knows about one docked surface. */
export interface LaneSurfaceState {
  readonly slot: LaneSlot;
  /** Layout height in px; 0 while the surface is hidden, off-layout or not anchored to the bottom. */
  readonly height: number;
  /** `position: fixed`: it stands over the page's end, so the footer keeps its height free. */
  readonly fixed: boolean;
}

/** The published row heights (each with its gap, 0 for an empty row). */
export interface LaneRows {
  readonly shell: number;
  readonly page: number;
  readonly transient: number;
  /** Height the page's end keeps free for fixed surfaces (sticky ones rest in the flow by themselves). */
  readonly reserve: number;
  /**
   * The page row stands in the launcher's own row (no shell bar under it): its bar ends before the
   * launcher's lane. With a shell bar the page row is one row up and takes the full width.
   * The transient row always keeps the lane free: the dial stands in its row.
   */
  readonly pageKeepsLauncherLane: boolean;
}

const row = (h: number): number => (h > 0 ? Math.round(h) + LANE_GAP_PX : 0);

/** The rows of the lane for a shell bar height and the docked surfaces. One row holds its tallest surface. */
export function laneRows(shellBar: number, surfaces: readonly LaneSurfaceState[]): LaneRows {
  const tallest = (slot: LaneSlot, fixedOnly = false): number =>
    surfaces.reduce((max, s) => (s.slot === slot && (!fixedOnly || s.fixed) ? Math.max(max, s.height) : max), 0);
  const shell = row(shellBar);
  return {
    shell,
    page: row(tallest('page')),
    transient: row(tallest('transient')),
    reserve: row(tallest('page', true)) + row(tallest('transient', true)),
    pageKeepsLauncherLane: shell === 0,
  };
}

/**
 * A surface's height for the lane: its layout height while it is shown and anchored to the bottom
 * (`position: sticky | fixed` with a real `bottom`); 0 while hidden, off-layout (`display: none`, a wider
 * window) or parked elsewhere (compact landscape puts a page bar under the header: `bottom: auto`).
 */
export function measureLaneSurface(el: HTMLElement, shown: boolean): { height: number; fixed: boolean } {
  if (!shown || typeof getComputedStyle !== 'function') return { height: 0, fixed: false };
  const cs = getComputedStyle(el);
  const anchored = (cs.position === 'fixed' || cs.position === 'sticky') && Number.isFinite(parseFloat(cs.bottom));
  return { height: anchored && cs.visibility !== 'hidden' ? el.offsetHeight : 0, fixed: cs.position === 'fixed' };
}

interface Docked {
  readonly slot: LaneSlot;
  readonly el: HTMLElement;
  shown: boolean;
  ro: ResizeObserver | null;
}

@Injectable({ providedIn: 'root' })
export class PhoneLaneService {
  private readonly docked = new Set<Docked>();
  private shellBar = 0;
  private frame = 0;
  private onResize: (() => void) | null = null;

  /** The fusion bar's phone stack (0 while it is not docked at the bottom). */
  setShellBar(px: number): void {
    if (px === this.shellBar) return;
    this.shellBar = px;
    this.publish();
  }

  /**
   * Docks a surface into a row. Returns its handle: `setShown` follows a hide-on-scroll or an open state,
   * `undock` takes it out again (call both from the owner; the element's own size is observed here).
   */
  dock(slot: LaneSlot, el: HTMLElement, shown = true): { setShown(on: boolean): void; undock(): void } {
    const d: Docked = { slot, el, shown, ro: null };
    this.docked.add(d);
    if (typeof ResizeObserver === 'function') {
      // Next frame: the published rows change the layout, inside the callback that is a "ResizeObserver loop".
      d.ro = new ResizeObserver(() => { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.publish(); }); });
      d.ro.observe(el);
    }
    if (!this.onResize && typeof window !== 'undefined') {
      // A media query can re-anchor a surface without resizing it (a page bar leaves the bottom in landscape).
      this.onResize = () => this.publish();
      window.addEventListener('resize', this.onResize, { passive: true });
    }
    this.publish();
    return {
      setShown: (on) => {
        if (d.shown === on) return;
        d.shown = on;
        this.publish();
      },
      undock: () => {
        d.ro?.disconnect();
        this.docked.delete(d);
        if (!this.docked.size && this.onResize) {
          window.removeEventListener('resize', this.onResize);
          this.onResize = null;
        }
        this.publish();
      },
    };
  }

  /** The rows as they stand now (measured). */
  rows(): LaneRows {
    return laneRows(this.shellBar, [...this.docked].map((d) => ({ slot: d.slot, ...measureLaneSurface(d.el, d.shown) })));
  }

  private publish(): void {
    const r = this.rows();
    setRootVar('--sc-lane-shell-h', `${r.shell}px`);
    setRootVar('--sc-lane-page-h', `${r.page}px`);
    setRootVar('--sc-lane-transient-h', `${r.transient}px`);
    setRootVar('--sc-lane-reserve', `${r.reserve}px`);
    setRootVar('--sc-lane-page-end', r.pageKeepsLauncherLane ? 'var(--sc-fab-clear-inline)' : '0px');
  }
}

/**
 * Docks the calling component's host into the lane. Call in the constructor; `shown` is read reactively
 * (a bar's hide-on-scroll signal), so a hidden bar gives its row back.
 */
export function dockInLane(slot: LaneSlot, shown: () => boolean = () => true): void {
  const lane = inject(PhoneLaneService);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  let handle: ReturnType<PhoneLaneService['dock']> | null = null;
  // After the render, not before it: a bar that returns still carries its hidden class (visibility: hidden) while a
  // plain effect runs, so it would be measured as 0 and nothing would measure it again (its size never changes).
  afterRenderEffect(() => {
    const on = shown();
    handle?.setShown(on);
  });
  // After the first render: the host has its size and its styles.
  afterNextRender(() => {
    handle = lane.dock(slot, host, shown());
  });
  inject(DestroyRef).onDestroy(() => handle?.undock());
}

/**
 * Docks an element of a template into the lane: `<div class="tray" scLane="transient">`.
 * The element keeps its own look and `position`; it reads its offset from the lane's tokens
 * (`bottom: var(--sc-lane-transient-bottom)` / `var(--sc-lane-page-bottom)`).
 * `[scLaneOff]="true"` leaves it out (a page that keeps its own arithmetic).
 */
@Directive({ selector: '[scLane]', standalone: true })
export class ScLaneDirective {
  readonly scLane = input.required<LaneSlot>();
  readonly scLaneOff = input(false, { transform: booleanAttribute });

  constructor() {
    const lane = inject(PhoneLaneService);
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let handle: ReturnType<PhoneLaneService['dock']> | null = null;
    afterNextRender(() => {
      if (!this.scLaneOff()) handle = lane.dock(this.scLane(), el);
    });
    inject(DestroyRef).onDestroy(() => handle?.undock());
  }
}
