import { ViewportScroller } from '@angular/common';
import { EnvironmentProviders, Injectable, OnDestroy, inject, provideEnvironmentInitializer } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, NavigationStart, Router, Scroll } from '@angular/router';
import { USER_EVENTS, scrollToFragmentWhenReady } from './fragment-scroll';
import { Subscription } from 'rxjs';

/**
 * Route data flag for a routed overlay: a child route that opens over its
 * parent page (own URL, browser back closes it) instead of replacing it,
 * e.g. the patch dossier at `/verse/patches/:line`.
 */
export const OVERLAY_ROUTE_DATA = 'scOverlay';

/** sessionStorage key: the scroll position of the page as it was left, for a reload of the same URL. */
export const RELOAD_SCROLL_KEY = 'sc.reloadScroll';
/** How long a reload keeps trying to reach the old position while the page fills in (ms). */
/** A Codex list loads its rows late: keep retrying the restore until then (or the user scrolls). */
const RESTORE_WINDOW_MS = 8000;
/** Extra wait while the page is still too short to reach the old position. */
const RESTORE_LOADING_GRACE_MS = 12000;

/** The position to restore after a reload, or null (other URL, nothing stored, bad data). */
export function reloadScrollTarget(stored: string | null, url: string): number | null {
  if (!stored) return null;
  try {
    const v = JSON.parse(stored) as { url?: unknown; y?: unknown };
    return v.url === url && typeof v.y === 'number' && v.y > 0 ? v.y : null;
  } catch {
    return null;
  }
}

/** The page under the overlay: the route chain up to (not into) an overlay route. */
export interface OverlayScrollState {
  /** Each non-overlay route of the primary chain, with its params. */
  readonly base: readonly { readonly route: unknown; readonly params: string }[];
  /** True when the chain ends in an overlay route. */
  readonly overlay: boolean;
  /** The URL's query string, serialized; absent = not tracked. */
  readonly query?: string;
}

export function overlayScrollState(root: ActivatedRouteSnapshot): OverlayScrollState {
  const base: { route: unknown; params: string }[] = [];
  let overlay = false;
  for (let node: ActivatedRouteSnapshot | null = root; node; node = node.firstChild) {
    if (node.routeConfig?.data?.[OVERLAY_ROUTE_DATA]) {
      overlay = true;
      break;
    }
    if (node.routeConfig) base.push({ route: node.routeConfig, params: JSON.stringify(node.params) });
  }
  return { base, overlay, query: JSON.stringify(root.queryParams ?? {}) };
}

/**
 * True when a navigation leaves the page underneath where it is, so its
 * scroll position must not move:
 *   * it only opens, closes or swaps a routed overlay over the same page;
 *   * it only rewrites the QUERY of the same page — in-page state that the
 *     page mirrors into its URL (the ship page's energy pips `?pw=`, a module
 *     swap `?loadout=`, a view switch). Every energy click used to throw the
 *     pilot back to the top of the ship (feedback on the classic view).
 */
export function keepsScroll(prev: OverlayScrollState | null, next: OverlayScrollState): boolean {
  if (!prev) return false;
  if (prev.base.length !== next.base.length) return false;
  const samePage = prev.base.every((b, i) => b.route === next.base[i].route && b.params === next.base[i].params);
  if (!samePage) return false;
  if (prev.overlay || next.overlay) return true;
  return prev.query !== undefined && next.query !== undefined && prev.query !== next.query;
}

/**
 * The app's scroll policy, in place of `scrollPositionRestoration: 'top'`
 * (admin feedback #245): every navigation still lands at the top, except one
 * that only opens or closes a routed overlay. Closing the patch dossier
 * (close button, Esc, scrim, browser back) used to throw the reader to the
 * top of the board instead of the card they had opened. The router keeps
 * emitting its `Scroll` events with restoration 'disabled'; anchors stay with
 * the router (`anchorScrolling: 'enabled'`), and a navigation with
 * `scroll: 'manual'` stays untouched as before.
 */
@Injectable({ providedIn: 'root' })
export class OverlayRouteScrollService implements OnDestroy {
  private readonly router = inject(Router);
  private readonly scroller = inject(ViewportScroller);
  private readonly keep = new Set<number>();
  private prev: OverlayScrollState | null = null;
  private sub: Subscription | null = null;
  private first = true;
  /** Scroll position per history entry (`navigationId`), saved as the page is left: Back/Forward lands where the reader was. */
  private readonly positions = new Map<number, number>();
  private readonly pendingRestore = new Map<number, number>();
  private currentId = 0;
  private cancelFragment: (() => void) | null = null;
  /** Ends the running Back/Forward restore loop (rAF + listeners); also on teardown. */
  private stopRestore: (() => void) | null = null;
  /** True while a reload is scrolling back to its old position (a programmatic scroll, not the user's). */
  restoring = false;

  init(): void {
    if (this.sub) return;
    this.scroller.setHistoryScrollRestoration('manual');
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        try {
          sessionStorage.setItem(RELOAD_SCROLL_KEY, JSON.stringify({ url: this.router.url, y: Math.round(window.scrollY) }));
        } catch {
          // Storage unavailable: a reload simply starts at the top.
        }
      });
    }
    this.sub = this.router.events.subscribe((e) => {
      if (e instanceof NavigationStart) {
        this.cancelFragment?.();
        this.cancelFragment = null;
        if (typeof window !== 'undefined' && this.currentId > 0 && !this.restoring) {
          this.positions.set(this.currentId, Math.round(window.scrollY));
          if (this.positions.size > 60) this.positions.delete(this.positions.keys().next().value as number);
        }
        const from = e.restoredState?.navigationId;
        const y = e.navigationTrigger === 'popstate' && from !== undefined ? this.positions.get(from) : undefined;
        if (y !== undefined && y > 0) this.pendingRestore.set(e.id, y);
      } else if (e instanceof NavigationEnd) {
        this.currentId = e.id;
        const next = overlayScrollState(this.router.routerState.snapshot.root);
        if (keepsScroll(this.prev, next)) this.keep.add(e.id);
        this.prev = next;
      } else if (e instanceof Scroll) {
        this.onScroll(e);
      }
    });
  }

  private onScroll(e: Scroll): void {
    const id = e.routerEvent instanceof NavigationEnd ? e.routerEvent.id : -1;
    if (this.first) {
      this.first = false;
      if (this.restoreAfterReload()) return;
    }
    const back = this.pendingRestore.get(id);
    this.pendingRestore.delete(id);
    if (this.keep.delete(id) || e.scrollBehavior === 'manual') return;
    if (back !== undefined) {
      this.scrollWhenTallEnough(back);
      return;
    }
    if (e.anchor) {
      if (typeof window !== 'undefined') this.cancelFragment = scrollToFragmentWhenReady(window, e.anchor);
      return;
    }
    this.scroller.scrollToPosition([0, 0], { behavior: 'instant' });
  }

  /** Back/Forward: the page fills in late, so keep trying until it is tall enough (or the reader scrolls). */
  private scrollWhenTallEnough(y: number): void {
    if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
    this.restoring = true;
    const until = Date.now() + RESTORE_WINDOW_MS;
    let userMoved = false;
    const stop = () => (userMoved = true);
    const opts = { passive: true, once: true } as AddEventListenerOptions;
    this.stopRestore?.();
    for (const ev of USER_EVENTS) window.addEventListener(ev, stop, opts);
    let raf = 0;
    const release = () => {
      for (const ev of USER_EVENTS) window.removeEventListener(ev, stop);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (this.stopRestore === release) this.stopRestore = null;
    };
    this.stopRestore = release;
    const step = () => {
      raf = 0;
      if (!userMoved) window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      const tooShort = document.documentElement.scrollHeight < y + window.innerHeight;
      if (userMoved || Math.abs(window.scrollY - y) < 2 || Date.now() > until + (tooShort ? RESTORE_LOADING_GRACE_MS : 0)) {
        release();
        requestAnimationFrame(() => (this.restoring = false));
        return;
      }
      raf = requestAnimationFrame(step);
    };
    step();
  }

  /** A reload of the same URL comes back at the old scroll position (cheap: retried while the page fills in). */
  private restoreAfterReload(): boolean {
    if (typeof window === 'undefined' || typeof performance === 'undefined') return false;
    const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== 'reload') return false;
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem(RELOAD_SCROLL_KEY);
      sessionStorage.removeItem(RELOAD_SCROLL_KEY);
    } catch {
      return false;
    }
    const y = reloadScrollTarget(stored, this.router.url);
    if (y === null) return false;
    this.restoring = true;
    const until = Date.now() + RESTORE_WINDOW_MS;
    let userMoved = false;
    const stop = () => (userMoved = true);
    const opts = { passive: true, once: true } as AddEventListenerOptions;
    for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(ev, stop, opts);
    const step = () => {
      if (!userMoved) window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      // Still too short to reach y (the list is loading): keep waiting a while longer.
      const tooShort = document.documentElement.scrollHeight < y + window.innerHeight;
      const expired = Date.now() > until + (tooShort ? RESTORE_LOADING_GRACE_MS : 0);
      if (userMoved || Math.abs(window.scrollY - y) < 2 || expired || typeof requestAnimationFrame !== 'function') {
        for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(ev, stop);
        requestAnimationFrame?.(() => (this.restoring = false));
        return;
      }
      requestAnimationFrame(step);
    };
    step();
    return true;
  }

  ngOnDestroy(): void {
    this.stopRestore?.();
    this.sub?.unsubscribe();
  }
}

/** Use with `withInMemoryScrolling({ scrollPositionRestoration: 'disabled', anchorScrolling: 'enabled' })`. */
export function provideOverlayRouteScroll(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => inject(OverlayRouteScrollService).init());
}
