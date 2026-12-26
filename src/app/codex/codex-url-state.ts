import { Location } from '@angular/common';
import { ActivatedRoute, NavigationEnd, NavigationSkipped, NavigationSkippedCode, ParamMap, Router } from '@angular/router';
import { Subscription } from 'rxjs';

/**
 * Mirror a list page's state (category, search, facets) into the query string
 * so Back from a detail page, a reload or a shared link lands on the same list.
 *
 * Deliberately NOT a router navigation: every `router.navigate` fires
 * NavigationEnd, which counted a page view per keystroke, scrolled the window
 * to the top (`scrollPositionRestoration: 'top'`) and could cancel a click
 * that was already navigating to a detail page (red-team review of the
 * archive audit, 2026-09-25). `replaceState` only rewrites the address bar
 * and keeps the history entry's state, so the router's own bookkeeping
 * (navigationId for back/forward) stays intact.
 *
 * `params` holds the page's own keys; null removes one. Keys it does not name
 * (`equipInto`, `equipSlot`, …) are kept. They are merged with the ADDRESS
 * BAR, not with the router's `queryParamsHandling: 'merge'`: the router never
 * learns about a `replaceState`, so its URL still holds the query the page
 * was opened with, and a key removed by an earlier call would come back.
 */
export function mirrorQueryParams(
  router: Router,
  route: ActivatedRoute,
  location: Location,
  params: Record<string, string | null>,
  /** true: a NEW history entry (a committed search, audit L33); default replaces. */
  push = false,
): void {
  try {
    const current = router.parseUrl(location.path()).queryParams;
    const tree = router.createUrlTree([], { relativeTo: route, queryParams: { ...current, ...params } });
    // The anchor stays: on /codex it names the part the reader is in (#more, admin feedback #319).
    const full = location.path(true);
    const hash = full.includes('#') ? full.slice(full.indexOf('#')) : '';
    const url = router.serializeUrl(tree) + hash;
    if (url === full) return;
    if (push) location.go(url, '', location.getState());
    else location.replaceState(url, '', location.getState());
  } catch {
    // A detached route (tests, a view outside the router): the list works, the URL stays as it was.
  }
}

/** What the address bar says about a page that is on screen. */
export interface PageAddress {
  readonly query: ParamMap;
  readonly fragment: string | null;
}

/**
 * The address bar's query and anchor while it stands on `route`'s own path, else null (another page, an
 * overlay route over this one, a detached route). Not the route's snapshot: that never hears of the
 * rewrites of {@link mirrorQueryParams}.
 */
export function pageAddress(router: Router, route: ActivatedRoute, location: Location): PageAddress | null {
  try {
    const pathOf = (url: string): string => url.split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, '');
    const url = location.path(true);
    if (pathOf(url) !== pathOf(router.serializeUrl(router.createUrlTree([], { relativeTo: route })))) return null;
    const tree = router.parseUrl(url);
    return { query: tree.queryParamMap, fragment: tree.fragment };
  } catch {
    return null;
  }
}

/** A navigation that ended on the page already on screen. */
export interface PageArrival extends PageAddress {
  /**
   * It only merged a parameter into the query (`queryParamsHandling: 'merge'`, e.g. the cart's). The router
   * merges with the query IT knows, so the page's own keys in the address bar may be old: the page writes its
   * state again instead of reading them.
   */
  readonly merged: boolean;
}

/**
 * Calls `arrive` when a link or Back/Forward leads to the page that is already on screen: the router keeps
 * the component then, so it has to read the new address itself. The navigation that created the page is left out.
 *
 * A skipped same-URL navigation counts too: the router does not know the entries the page itself pushed or
 * rewrote, so Back onto the URL the router last saw is "the same URL" to it. The page's own writes are no
 * navigations and never come back here.
 */
export function onPageArrival(router: Router, route: ActivatedRoute, location: Location, arrive: (to: PageArrival) => void): Subscription {
  const own = router.currentNavigation()?.id;
  return router.events.subscribe((e) => {
    const same = e instanceof NavigationSkipped && e.code === NavigationSkippedCode.IgnoredSameUrlNavigation;
    if (!same && !(e instanceof NavigationEnd)) return;
    if (e.id === own) return;
    const address = pageAddress(router, route, location);
    if (address) arrive({ ...address, merged: router.currentNavigation()?.extras.queryParamsHandling === 'merge' });
  });
}
