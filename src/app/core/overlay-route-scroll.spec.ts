import type { Mock } from 'vitest';
import { Location, ViewportScroller } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterOutlet, Routes, Scroll, provideRouter, withInMemoryScrolling } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import {
  OVERLAY_ROUTE_DATA,
  OverlayScrollState,
  keepsScroll,
  provideOverlayRouteScroll,
} from './overlay-route-scroll';
import { VERSE_ROUTES } from '../verse/verse.routes';

@Component({ selector: 'sc-test-page', template: '' })
class PageComponent {}

@Component({ selector: 'sc-test-root', imports: [RouterOutlet], template: '<router-outlet />' })
class RootComponent {}

const board = { path: 'board' };
const ROUTES: Routes = [
  {
    path: 'board',
    component: PageComponent,
    children: [{ path: ':line', component: PageComponent, data: { [OVERLAY_ROUTE_DATA]: true } }],
  },
  { path: 'other', component: PageComponent },
  { path: 'item/:id', component: PageComponent },
];


describe('keepsScroll', () => {
  const st = (overlay: boolean, params = '{}', route: unknown = board): OverlayScrollState => ({
    base: [{ route, params }],
    overlay,
  });

  it('keeps the page scroll when an overlay opens, closes or swaps over the same page', () => {
    expect(keepsScroll(st(false), st(true))).toBe(true);
    expect(keepsScroll(st(true), st(false))).toBe(true);
    expect(keepsScroll(st(true), st(true))).toBe(true);
  });

  it('scrolls for every other navigation', () => {
    expect(keepsScroll(null, st(true))).toBe(false);
    expect(keepsScroll(st(false), st(false))).toBe(false);
    expect(keepsScroll(st(true), st(false, '{}', { path: 'other' }))).toBe(false);
    expect(keepsScroll(st(false, '{"id":"1"}'), st(true, '{"id":"2"}'))).toBe(false);
  });

  it('keeps the scroll when only the query of the same page changes (energy pips, module swap)', () => {
    const q = (query: string, params = '{}', route: unknown = board): OverlayScrollState => ({
      base: [{ route, params }],
      overlay: false,
      query,
    });
    expect(keepsScroll(q('{"pw":"a"}'), q('{"pw":"b"}'))).toBe(true);
    expect(keepsScroll(q('{}'), q('{"loadout":"x"}'))).toBe(true);
    // same URL again, another page, or other path params still land at the top
    expect(keepsScroll(q('{"pw":"a"}'), q('{"pw":"a"}'))).toBe(false);
    expect(keepsScroll(q('{}'), q('{"pw":"a"}', '{}', { path: 'other' }))).toBe(false);
    expect(keepsScroll(q('{}', '{"id":"1"}'), q('{"pw":"a"}', '{"id":"2"}'))).toBe(false);
  });
});

describe('OverlayRouteScrollService (feedback #245)', () => {
  let router: Router;
  let location: Location;
  let toTop: Mock;
  let host: HTMLElement;

  beforeEach(() => {
    const scroller = {
      scrollToPosition: vi.fn().mockName("ViewportScroller.scrollToPosition"),
      getScrollPosition: vi.fn().mockName("ViewportScroller.getScrollPosition"),
      scrollToAnchor: vi.fn().mockName("ViewportScroller.scrollToAnchor"),
      setHistoryScrollRestoration: vi.fn().mockName("ViewportScroller.setHistoryScrollRestoration"),
      setOffset: vi.fn().mockName("ViewportScroller.setOffset")
    };
    scroller.getScrollPosition.mockReturnValue([0, 1800]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(ROUTES, withInMemoryScrolling({ scrollPositionRestoration: 'disabled', anchorScrolling: 'enabled' })),
        provideLocationMocks(),
        { provide: ViewportScroller, useValue: scroller },
        provideOverlayRouteScroll(),
      ],
    });
    // The router starts its scroller on bootstrap, as in the app.
    host = document.createElement('sc-test-root');
    document.body.appendChild(host);
    TestBed.inject(ApplicationRef).bootstrap(RootComponent, host);
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    toTop = scroller.scrollToPosition;
  });

  afterEach(() => host.remove());

  /**
   * Runs a navigation and waits for the router's Scroll event (it waits for a timeout and an
   * animation frame), then one more task for the scroller's reaction. A fixed 40 ms wait was
   * too short under a loaded full run.
   */
  async function settled(navigate: () => unknown): Promise<void> {
    const scrolled = firstValueFrom(router.events.pipe(filter((e) => e instanceof Scroll)));
    await navigate();
    await scrolled;
    await new Promise((r) => setTimeout(r));
  }

  const go = (url: string) => settled(() => router.navigateByUrl(url));

  it('opening and closing the overlay (link, Esc, close button) leaves the board where it was', async () => {
    await go('/board');
    toTop.mockClear();
    await go('/board/4.10');
    await go('/board?q=ship');
    expect(toTop).not.toHaveBeenCalled();
  });

  it('browser back out of the overlay leaves the board where it was', async () => {
    await go('/board');
    await go('/board/4.10');
    toTop.mockClear();
    await settled(() => location.back());
    expect(location.path()).toBe('/board');
    expect(toTop).not.toHaveBeenCalled();
  });

  it('any other navigation still lands at the top', async () => {
    await go('/board/4.10');
    toTop.mockClear();
    await go('/other');
    expect(toTop).toHaveBeenCalledWith([0, 0], { behavior: 'instant' });
    toTop.mockClear();
    await settled(() => location.back());
    expect(toTop).toHaveBeenCalledWith([0, 0], { behavior: 'instant' });
  });

  it('an anchor link stays with the router', async () => {
    await go('/other');
    toTop.mockClear();
    await go('/item/1#specs');
    expect(toTop).not.toHaveBeenCalled();
  });
});

describe('VERSE_ROUTES', () => {
  it('marks the patch dossier as a routed overlay', () => {
    const patches = VERSE_ROUTES.find((r) => r.path === 'patches');
    expect(patches?.children?.[0].data?.[OVERLAY_ROUTE_DATA]).toBe(true);
  });
});
