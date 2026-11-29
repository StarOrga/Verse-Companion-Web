import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { BetaService } from '../core/beta.service';
import { HangarService } from '../hangar/hangar.service';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { HqInventoryService } from './data/hq-inventory.service';
import { HqLandingComponent } from './hq-landing.component';
import { HqNavComponent } from './hq-nav.component';
import { HqPageFrameComponent } from './hq-page-frame.component';
import { HqPageNavService } from './hq-page-nav.service';
import { HQ_PAGES, hqEinsatzHref, hqPage, hqPageHref, hqPageOfFragment, hqPageOfSegment, hqStockLink } from './hq-routes';
import { NachschubService } from './nachschub/nachschub.service';
import { HqLiveService } from './now/hq-live.service';

/*
 * Concept hq-redesign-prototype (2026-11-29): the five-page scroll landing (HqPagesComponent, its rail, cue,
 * hotkeys and stepwise build) is retired under the beta shell. Its coverage moves here: the route helpers,
 * the landing (Start + strip / classic overview), the HQ tab strip and the page frame.
 */

@Component({ selector: 'sc-hq-start', standalone: true, template: 'start' })
class StartStub { readonly patch = input<unknown>(null); }
@Component({ selector: 'sc-hq-overview', standalone: true, template: 'overview' })
class OverviewStub {}
@Component({ selector: 'sc-hq-live-ticker', standalone: true, template: '' })
class TickerStub { readonly page = input<unknown>(null); }
@Component({ selector: 'sc-hq-stock', standalone: true, template: '<p class="stub">stock</p>' })
class StockStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-plan', standalone: true, template: '<p class="stub">plan</p>' })
class PlanStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-now', standalone: true, template: '<p class="stub">now</p>' })
class NowStub { readonly headless = input(false); }
@Component({ selector: 'sc-hq-stats', standalone: true, template: '<p class="stub">stats</p>' })
class StatsStub { readonly headless = input(false); }

function providers(shell = true, page = 'planen') {
  return [
    provideRouter([]),
    provideLocationMocks(),
    provideTranslateService({ fallbackLang: 'en' }),
    { provide: BetaService, useValue: { isEnabled: () => signal(shell) } },
    { provide: HqLiveService, useValue: { state: signal(null), events: signal([]) } },
    { provide: NachschubService, useValue: { active: signal([{ id: 'n1' }]), loaded: signal(true), ensureLoaded: () => Promise.resolve(), reconcile: () => Promise.resolve() } },
    { provide: HqInventoryService, useValue: { items: signal([]), loaded: signal(true), error: signal(null), load: () => Promise.resolve() } },
    { provide: HangarService, useValue: { ships: signal([]), error: signal(null), loadAll: () => Promise.resolve() } },
    { provide: ActivatedRoute, useValue: { data: of({ page }), snapshot: { data: { page }, fragment: null } } },
  ];
}

describe('hq-routes page helpers (routed pages)', () => {
  it('orders the pages as the tabs: Lager, Planen, Statistik after Start; Jetzt is the side element, last', () => {
    expect([...HQ_PAGES]).toEqual(['start', 'inventar', 'planen', 'statistik', 'jetzt']);
  });

  it('builds a real route per page; Start is /hq', () => {
    expect(hqPageHref('start')).toBe('/hq');
    expect(hqPageHref('inventar')).toBe('/hq/storage');
    expect(hqPageHref('jetzt')).toBe('/hq/now');
    expect(hqPage('planen')).toEqual({ commands: ['/hq/plan'], fragment: undefined });
    expect(hqEinsatzHref('e 1')).toBe('/hq/plan?einsatz=e%201');
    expect(hqStockLink({ tab: 'hangar' })).toEqual({ commands: ['/hq/storage'], fragment: undefined, queryParams: { bestand: 'hangar' } });
    expect(hqPageOfSegment('storage')).toBe('inventar');
    expect(hqPageOfSegment('lager')).toBeNull();
    expect(hqPageOfSegment('nope')).toBeNull();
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
    TestBed.overrideComponent(HqLandingComponent, { set: { imports: [StartStub, HqNavComponent, OverviewStub, TickerStub] } });
    const f = TestBed.createComponent(HqLandingComponent);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('beta off: today\'s overview stays', () => {
    const el = mount(false);
    expect(el.querySelector('sc-hq-overview')).not.toBeNull();
    expect(el.querySelector('sc-hq-start')).toBeNull();
  });

  it('beta on: the cinematic Start with the HQ tab strip, Start marked current', () => {
    const el = mount(true);
    expect(el.querySelector('sc-hq-start')).not.toBeNull();
    expect(el.querySelector('sc-hq-overview')).toBeNull();
    expect(el.querySelector('sc-hq-nav a[aria-current="page"]')?.getAttribute('href')).toBe('/hq');
    expect(TestBed.inject(ShellChromeService).hqPage()).toBe('start');
  });
});

describe('HqNavComponent', () => {
  it('is Start + three real tab anchors (Jetzt is a side pill, not a tab), hotkeys 1-4, the running Nachschub count on Planen', () => {
    TestBed.configureTestingModule({ providers: providers() });
    const f = TestBed.createComponent(HqNavComponent);
    f.componentRef.setInput('active', 'jetzt');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const links = Array.from(el.querySelectorAll('a.tab'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/hq', '/hq/storage', '/hq/plan', '/hq/stats']);
    expect(links.map((a) => a.getAttribute('aria-keyshortcuts'))).toEqual([null, '1', '2', '3']);
    expect(links.some((a) => a.getAttribute('aria-current') === 'page')).toBe(false);
    expect(links[2].querySelector('.n')?.textContent?.trim()).toBe('1');
    // Jetzt: outside the tab row, reachable on every page, quiet while no game sends data
    const pill = el.querySelector('a.now');
    expect(pill?.getAttribute('href')).toBe('/hq/now');
    expect(pill?.getAttribute('aria-keyshortcuts')).toBe('4');
    expect(pill?.getAttribute('aria-current')).toBe('page');
    expect(pill?.classList).not.toContain('live');
    expect(el.querySelector('nav.strip')?.contains(pill!)).toBe(false);
  });
});

describe('HqPageFrameComponent', () => {
  function mount(page: string) {
    TestBed.configureTestingModule({ providers: providers(true, page) });
    TestBed.overrideComponent(HqPageFrameComponent, {
      set: { imports: [TranslatePipe, PageHeaderComponent, HqNavComponent, StockStub, PlanStub, NowStub, StatsStub, TickerStub] },
    });
    const f = TestBed.createComponent(HqPageFrameComponent);
    f.detectChanges();
    return f;
  }

  it('renders one page header (the only h1), the tab strip and the page content headless', () => {
    const f = mount('planen');
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelector('h1')?.textContent).toContain('hq.pages.planen');
    expect(el.querySelector('sc-hq-nav a[aria-current="page"]')?.getAttribute('href')).toBe('/hq/plan');
    expect(el.querySelector('sc-hq-plan')).not.toBeNull();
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
