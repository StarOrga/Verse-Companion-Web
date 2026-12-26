import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { BetaService } from '../core/beta.service';
import { HangarService } from '../hangar/hangar.service';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { useViewport } from '../testing/viewport';
import { HqInventoryService } from './data/hq-inventory.service';
import { EventHqService } from './events/event-hq.service';
import { AnalyticsService } from '../core/analytics.service';
import { HqPlacesService } from './chart/hq-places.service';
import { HQ_VIEW_KEY, type HqView, HqViewService } from './chart/hq-view.service';
import { HqLandingComponent } from './hq-landing.component';
import { HqPageFrameComponent } from './hq-page-frame.component';
import { HqPageNavService, hqPageHotkey } from './hq-page-nav.service';
import { hotkeyPage } from './hq-page-scroll';
import { HqRailComponent } from './hq-rail.component';
import { HQ_PAGES, hqEinsatzHref, hqPage, hqPageHref, hqPageOfFragment, hqPageOfSegment, hqPageOfUrl, hqProposeLink, hqStockLink } from './hq-routes';
import { HqShellComponent } from './hq-shell.component';
import { NachschubService } from './nachschub/nachschub.service';
import { HqAppConnectionService } from './now/hq-app-connection.service';
import { HqLiveService } from './now/hq-live.service';
// The app's global stylesheet as text: the phone crumb rule under test lives there, not in a component.
// @ts-expect-error a text import of a stylesheet has no type declaration
import globalStyles from '../../styles.scss' with { loader: 'text' };

/*
 * HQ redesign (2026-11-29): the five-page scroll landing is retired under the beta shell. Every HQ page is a route
 * (Start + the page frame); the way between them is the left-edge rail and the phone bottom bar of the HQ frame.
 * No tab row, no "Now" pill, no floating app pill.
 */

@Component({ selector: 'sc-hq-start', standalone: true, template: 'start' })
class StartStub {}
@Component({ selector: 'sc-hq-overview', standalone: true, template: 'overview' })
class OverviewStub {}
@Component({ selector: 'sc-hq-stock', standalone: true, template: '<p class="stub">stock</p>' })
class StockStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-plan', standalone: true, template: '<p class="stub">plan</p>' })
class PlanStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-now', standalone: true, template: '<p class="stub">now</p>' })
class NowStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-stats', standalone: true, template: '<p class="stub">stats</p>' })
class StatsStub { readonly headless = input(false); }

const gameLive = signal(false);
afterEach(() => localStorage.removeItem(HQ_VIEW_KEY));

function providers(shell = true, page = 'planen', view: HqView = 'classic') {
  localStorage.setItem(HQ_VIEW_KEY, view);
  gameLive.set(false);
  return [
    provideRouter([{ path: '**', children: [] }]),
    provideLocationMocks(),
    provideTranslateService({ fallbackLang: 'en' }),
    { provide: BetaService, useValue: { isEnabled: () => signal(shell) } },
    { provide: HqLiveService, useValue: { state: signal(null), events: signal([]) } },
    { provide: HqAppConnectionService, useValue: { gameLive } },
    { provide: EventHqService, useValue: { hasOpen: signal(false), ensure: () => undefined } },
    { provide: NachschubService, useValue: { active: signal([{ id: 'n1' }]), loaded: signal(true), ensureLoaded: () => Promise.resolve(), reconcile: () => Promise.resolve() } },
    { provide: HqInventoryService, useValue: { items: signal([]), loaded: signal(true), error: signal(null), load: () => Promise.resolve() } },
    { provide: HangarService, useValue: { ships: signal([]), error: signal(null), loadAll: () => Promise.resolve() } },
    { provide: ActivatedRoute, useValue: { data: of({ page }), snapshot: { data: { page }, fragment: null, queryParamMap: convertToParamMap({}) } } },
  ];
}

describe('hq-routes page helpers (routed pages)', () => {
  it('orders the pages as the rail and the phone bar show them: Start, Storage, Now, Plan, Stats', () => {
    expect([...HQ_PAGES]).toEqual(['start', 'inventar', 'jetzt', 'planen', 'statistik']);
  });

  it('keeps the hotkeys the rail defines: 1 Storage, 2 Now, 3 Plan, 4 Stats, none for Start', () => {
    expect(HQ_PAGES.map((p) => hqPageHotkey(p))).toEqual([null, 1, 2, 3, 4]);
    const key = (k: string) => hotkeyPage(new KeyboardEvent('keydown', { key: k }), false);
    expect(['1', '2', '3', '4', '5'].map(key)).toEqual(['inventar', 'jetzt', 'planen', 'statistik', null]);
  });

  it('builds a real route per page; Start is /hq', () => {
    expect(hqPageHref('start')).toBe('/hq');
    expect(hqPageHref('inventar')).toBe('/hq/storage');
    expect(hqPageHref('jetzt')).toBe('/hq/now');
    expect(hqPageHref('statistik')).toBe('/hq/stats');
    expect(hqPage('planen')).toEqual({ commands: ['/hq/plan'], fragment: undefined });
    expect(hqEinsatzHref('e 1')).toBe('/hq/plan?einsatz=e%201');
    expect(hqProposeLink('n1')).toEqual({ commands: ['/hq/plan'], fragment: undefined, queryParams: { propose: 'n1' } });
    expect(hqStockLink({ tab: 'hangar' })).toEqual({ commands: ['/hq/storage'], fragment: undefined, queryParams: { bestand: 'hangar' } });
    expect(hqPageOfSegment('storage')).toBe('inventar');
    expect(hqPageOfSegment('lager')).toBeNull();
    expect(hqPageOfSegment('nope')).toBeNull();
    expect(hqPageOfUrl('/hq')).toBe('start');
    expect(hqPageOfUrl('/hq?cart=1')).toBe('start');
    expect(hqPageOfUrl('/hq/plan?einsatz=e1')).toBe('planen');
    expect(hqPageOfUrl('/hq/now#x')).toBe('jetzt');
    expect(hqPageOfUrl('/hq/hangar/sh1')).toBeNull();
    expect(hqPageOfUrl('/hqx')).toBeNull();
    expect(hqPageOfUrl('/codex')).toBeNull();
  });

  it('still reads old landing fragments (they redirect to the route), #bestand included', () => {
    expect(hqPageOfFragment('#planen')).toBe('planen');
    expect(hqPageOfFragment('bestand')).toBe('inventar');
    expect(hqPageOfFragment(null)).toBeNull();
  });
});

describe('HqLandingComponent', () => {
  function mount(shell: boolean) {
    TestBed.configureTestingModule({ providers: providers(shell) });
    TestBed.overrideComponent(HqLandingComponent, { set: { imports: [StartStub, OverviewStub] } });
    const f = TestBed.createComponent(HqLandingComponent);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('beta off: today\'s overview stays', () => {
    const el = mount(false);
    expect(el.querySelector('sc-hq-overview')).not.toBeNull();
    expect(el.querySelector('sc-hq-start')).toBeNull();
  });

  it('beta on: the Start page, reported as the HQ page in view; no tab row, no floating app pill', () => {
    const el = mount(true);
    expect(el.querySelector('sc-hq-start')).not.toBeNull();
    expect(el.querySelector('sc-hq-overview')).toBeNull();
    expect(el.querySelector('sc-hq-nav, sc-hq-live-ticker, sc-hq-app-launch')).toBeNull();
    expect(TestBed.inject(ShellChromeService).hqPage()).toBe('start');
  });
});

describe('HqRailComponent (the HQ navigation, >= 1024px)', () => {
  function mount(active: string | null) {
    TestBed.configureTestingModule({ providers: providers() });
    TestBed.inject(ShellChromeService).setHqPage(active as never);
    const f = TestBed.createComponent(HqRailComponent);
    f.detectChanges();
    return f;
  }
  const stops = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLAnchorElement>('a.stop'));

  it('five stops in today\'s order, each a real anchor to its page route, digits 1 to 4 as hotkeys', () => {
    const el = mount('start').nativeElement as HTMLElement;
    expect(stops(el).map((a) => a.getAttribute('href'))).toEqual(['/hq', '/hq/storage', '/hq/now', '/hq/plan', '/hq/stats']);
    expect(stops(el).map((a) => a.getAttribute('aria-keyshortcuts'))).toEqual([null, '1', '2', '3', '4']);
  });

  it('aria-current="page" follows the route', () => {
    const f = mount('planen');
    const el = f.nativeElement as HTMLElement;
    expect(stops(el).map((a) => a.getAttribute('aria-current'))).toEqual([null, null, null, 'page', null]);
    TestBed.inject(ShellChromeService).setHqPage('statistik');
    f.detectChanges();
    expect(stops(el).map((a) => a.getAttribute('aria-current'))).toEqual([null, null, null, null, 'page']);
  });

  it('a plain click is a router navigation, a modified click is left to the browser', () => {
    const el = mount('start').nativeElement as HTMLElement;
    const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const plan = stops(el)[3];
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    plan.addEventListener('click', (e) => e.preventDefault(), { once: true });
    plan.dispatchEvent(ctrl);
    expect(go).not.toHaveBeenCalled();
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    plan.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(go).toHaveBeenCalledWith(['/hq/plan'], { queryParams: {} });
  });

  it('the Now stop carries the green live dot only while the game sends live data', () => {
    const f = mount('start');
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.livedot')).toBeNull();
    gameLive.set(true);
    f.detectChanges();
    const dots = el.querySelectorAll('.livedot');
    expect(dots.length).toBe(1);
    expect(dots[0].closest('a')?.getAttribute('href')).toBe('/hq/now');
    expect(dots[0].getAttribute('aria-label')).toBe('hq.rail.live');
    gameLive.set(false);
    f.detectChanges();
    expect(el.querySelector('.livedot')).toBeNull();
  });
});

describe('HqShellComponent under the beta shell', () => {
  function mount(shell: boolean, page: string | null) {
    TestBed.configureTestingModule({ providers: providers(shell) });
    TestBed.inject(ShellChromeService).setHqPage(page as never);
    const f = TestBed.createComponent(HqShellComponent);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('an HQ page gets the rail and the phone bar; the classic tab bar and the tab strip are gone', () => {
    const el = mount(true, 'inventar');
    expect(el.querySelector('sc-hq-rail')).not.toBeNull();
    expect(el.querySelector('sc-hq-page-bar')).not.toBeNull();
    expect(el.querySelector('sc-hq-nav')).toBeNull();
    expect(el.querySelector('nav.hq-tabs')).toBeNull();
  });

  it('off the five pages (a hangar ship page) and in the classic view there is neither', () => {
    expect(mount(true, null).querySelector('sc-hq-rail, sc-hq-page-bar')).toBeNull();
    TestBed.resetTestingModule();
    expect(mount(false, null).querySelector('sc-hq-rail, sc-hq-page-bar')).toBeNull();
  });

  it('hotkeys 1 to 4 open a page as a router navigation, only on an HQ page of the beta shell', () => {
    mount(true, 'start');
    const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }));
    expect(go).toHaveBeenCalledWith(['/hq/now'], { queryParams: {} });
    go.mockClear();
    TestBed.inject(ShellChromeService).setHqPage(null);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true, cancelable: true }));
    expect(go).not.toHaveBeenCalled();
  });
});

describe('HqPageFrameComponent', () => {
  function mount(page: string) {
    TestBed.configureTestingModule({ providers: providers(true, page) });
    TestBed.overrideComponent(HqPageFrameComponent, {
      set: { imports: [TranslatePipe, PageHeaderComponent, StockStub, PlanStub, NowStub, StatsStub] },
    });
    const f = TestBed.createComponent(HqPageFrameComponent);
    f.detectChanges();
    return f;
  }

  it('renders one page header (the only h1) and the page content headless; no tab row, no app pill', () => {
    const f = mount('planen');
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelector('h1')?.textContent).toContain('hq.pages.planen');
    expect(el.querySelector('sc-hq-plan')).not.toBeNull();
    expect(el.querySelector('sc-hq-nav, sc-hq-live-ticker, sc-hq-app-launch')).toBeNull();
    expect(TestBed.inject(ShellChromeService).hqPage()).toBe('planen');
  });

  it('has no HQ eyebrow: the crumb carries the area', () => {
    const el = mount('inventar').nativeElement as HTMLElement;
    expect(el.querySelector('.eyebrow')).toBeNull();
    expect(el.querySelector('h1')?.textContent).toContain('hq.pages.inventar');
  });

  it('a page asked for from code is a router navigation (one history entry), with the route focus on Planen', () => {
    mount('jetzt');
    const router = TestBed.inject(Router);
    const go = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const nav = TestBed.inject(HqPageNavService);
    nav.routeFocus.set({ id: 'e1' });
    nav.open('planen');
    expect(go).toHaveBeenCalledWith(['/hq/plan'], { queryParams: { einsatz: 'e1' } });
  });
});

@Component({ selector: 'sc-hq-chart-now', standalone: true, template: 'chart now' })
class ChartNowStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-chart-stats', standalone: true, template: 'chart stats' })
class ChartStatsStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-chart-shelf', standalone: true, template: 'shelf' })
class ShelfStub {}
@Component({ selector: 'sc-hq-chart-start', standalone: true, template: 'chart start' })
class ChartStartStub {}

describe('the two views of the HQ (2026-12-26)', () => {
  const load = vi.fn();
  function mount(page: string) {
    load.mockClear();
    TestBed.configureTestingModule({ providers: [...providers(true, page, 'chart'), { provide: AnalyticsService, useValue: { track: () => undefined } }, { provide: HqPlacesService, useValue: { load, clock: signal(0) } }] });
    TestBed.overrideComponent(HqPageFrameComponent, {
      set: { imports: [TranslatePipe, PageHeaderComponent, StockStub, PlanStub, NowStub, StatsStub, ChartNowStub, ChartStatsStub, ShelfStub] },
    });
    const f = TestBed.createComponent(HqPageFrameComponent);
    f.detectChanges();
    return f;
  }

  for (const [page, chart, classic] of [['inventar', 'sc-hq-chart-shelf', 'sc-hq-stock'], ['jetzt', 'sc-hq-chart-now', 'sc-hq-now'], ['statistik', 'sc-hq-chart-stats', 'sc-hq-stats'], ['planen', 'sc-hq-plan', 'sc-hq-plan']]) {
    it(`${page}: the switch changes between the chart and the previous page in place`, () => {
      const f = mount(page);
      const el = f.nativeElement as HTMLElement;
      expect(el.classList.contains('hq-chart')).toBe(true);
      expect(el.querySelector(chart)).not.toBeNull();
      TestBed.inject(HqViewService).toggle();
      f.detectChanges();
      expect(el.classList.contains('hq-chart')).toBe(false);
      expect(el.querySelector(classic)).not.toBeNull();
      if (chart !== classic) expect(el.querySelector(chart)).toBeNull();
      expect(el.querySelectorAll('h1').length).toBe(1);
    });
  }

  it('only the chart loads what it joins at the places', () => {
    mount('jetzt');
    expect(load).toHaveBeenCalledTimes(1);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [...providers(true, 'jetzt', 'classic'), { provide: HqPlacesService, useValue: { load, clock: signal(0) } }] });
    TestBed.overrideComponent(HqPageFrameComponent, { set: { imports: [TranslatePipe, PageHeaderComponent, NowStub] } });
    load.mockClear();
    TestBed.createComponent(HqPageFrameComponent).detectChanges();
    expect(load).not.toHaveBeenCalled();
  });

  it('Start switches too', () => {
    TestBed.configureTestingModule({ providers: [...providers(true, 'start', 'chart'), { provide: AnalyticsService, useValue: { track: () => undefined } }] });
    TestBed.overrideComponent(HqLandingComponent, { set: { imports: [StartStub, OverviewStub, ChartStartStub] } });
    const f = TestBed.createComponent(HqLandingComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('sc-hq-chart-start')).not.toBeNull();
    TestBed.inject(HqViewService).toggle();
    f.detectChanges();
    expect(el.querySelector('sc-hq-chart-start')).toBeNull();
    expect(el.querySelector('sc-hq-start')).not.toBeNull();
  });
});

/*
 * The phone crumb rule (round 2: "„HQ“-Krümel über dem Titel am Handy - eine kleine Zeile „HQ ›“ nur am Handy").
 * Under the beta shell a phone hides every page header's crumbs (the bar's route line repeats them); an HQ page opts
 * back in with `data-phone-crumb`, because the phone bar shows no area name. The rule lives in the global
 * stylesheet, which specs do not load: its phone block is taken from the real file and applied here.
 */
describe('HQ phone crumb rule', () => {
  useViewport(390, 844);

  /** The `@media (max-width: 720px)` block of styles.scss that holds the crumb rules (plain CSS inside). */
  function phoneCrumbCss(): string {
    const src = globalStyles as string;
    const at = src.indexOf('sc-page-header[data-phone-crumb]');
    const open = src.lastIndexOf('@media (max-width: 720px) {', at);
    let depth = 0;
    for (let i = src.indexOf('{', open); i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
    }
    return '';
  }

  let style: HTMLStyleElement;
  beforeEach(() => {
    style = document.createElement('style');
    style.textContent = phoneCrumbCss();
    document.head.appendChild(style);
    document.documentElement.setAttribute('data-sc-bar', 'bar');
  });
  afterEach(() => {
    style.remove();
    document.documentElement.removeAttribute('data-sc-bar');
  });

  function mountFrame(page: string) {
    TestBed.configureTestingModule({ providers: providers(true, page) });
    TestBed.overrideComponent(HqPageFrameComponent, {
      set: { imports: [TranslatePipe, PageHeaderComponent, StockStub, PlanStub, NowStub, StatsStub] },
    });
    const f = TestBed.createComponent(HqPageFrameComponent);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('the stylesheet still carries the rule (the block under test is the real one)', () => {
    const css = phoneCrumbCss();
    expect(css).toContain('html[data-sc-bar] sc-page-header nav.crumbs { display: none; }');
    expect(css).toContain('html[data-sc-bar] sc-page-header[data-phone-crumb] nav.crumbs');
  });

  it('on a phone every HQ page keeps the one-line crumb "HQ ›" above its title, a real anchor to /hq', () => {
    for (const page of ['inventar', 'jetzt', 'planen', 'statistik']) {
      const el = mountFrame(page);
      const header = el.querySelector('sc-page-header')!;
      expect(header.hasAttribute('data-phone-crumb')).toBe(true);
      const crumbs = header.querySelector<HTMLElement>('nav.crumbs')!;
      expect(getComputedStyle(crumbs).display).toBe('block');
      const link = crumbs.querySelector<HTMLAnchorElement>('a.crumb')!;
      expect(link.getAttribute('href')).toBe('/hq');
      expect(link.textContent).toContain('hq.title');
      expect(getComputedStyle(link, '::after').content).toContain('›');
      // above the title: the crumb's box ends before the h1 starts
      expect(crumbs.getBoundingClientRect().bottom).toBeLessThanOrEqual(el.querySelector('h1')!.getBoundingClientRect().top);
      el.remove();
      TestBed.resetTestingModule();
    }
  });

  it('a longer phone crumb row has one separator between crumbs and the trailing one after the last only', () => {
    @Component({
      standalone: true,
      imports: [PageHeaderComponent],
      template: `<sc-page-header data-phone-crumb [crumbs]="crumbs" title="Crew-Auftrag" />`,
    })
    class TwoCrumbs {
      readonly crumbs = [{ labelKey: 'hq.title', link: ['/hq'] }, { labelKey: 'hq.pages.planen', link: ['/hq/plan'] }];
    }
    TestBed.configureTestingModule({ providers: providers() });
    const f = TestBed.createComponent(TwoCrumbs);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    const links = [...(f.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('nav.crumbs a.crumb')];
    expect(links.length).toBe(2);
    // "HQ › Planen ›": the header separates crumbs (li + li::before); the trailing mark sits after the last link only.
    expect(getComputedStyle(links[0], '::after').content).not.toContain('›');
    expect(getComputedStyle(links[1], '::after').content).toContain('›');
    expect(getComputedStyle(links[1].parentElement!, '::before').content).toContain('›');
    (f.nativeElement as HTMLElement).remove();
  });

  it('a page header that does not opt in stays without crumbs on a phone (the bar\'s route line carries them)', () => {
    @Component({
      standalone: true,
      imports: [PageHeaderComponent],
      template: `<sc-page-header [crumbs]="crumbs" title="Other" />`,
    })
    class Plain {
      readonly crumbs = [{ labelKey: 'hq.title', link: ['/hq'] }];
    }
    TestBed.configureTestingModule({ providers: providers() });
    const f = TestBed.createComponent(Plain);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    const crumbs = (f.nativeElement as HTMLElement).querySelector<HTMLElement>('nav.crumbs')!;
    expect(getComputedStyle(crumbs).display).toBe('none');
    (f.nativeElement as HTMLElement).remove();
  });
});
