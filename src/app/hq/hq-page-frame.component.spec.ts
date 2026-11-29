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
@Component({ selector: 'sc-hq-spots', standalone: true, template: '<p class="stub">spots</p>' })
class SpotsStub { readonly headless = input(false); }

function providers(shell = true, page = 'planen') {
  return [
    provideRouter([]),
    provideLocationMocks(),
    provideTranslateService({ fallbackLang: 'en' }),
    { provide: BetaService, useValue: { isEnabled: () => signal(shell) } },
    { provide: NachschubService, useValue: { active: signal([{ id: 'n1' }]), loaded: signal(true), ensureLoaded: () => Promise.resolve(), reconcile: () => Promise.resolve() } },
    { provide: HqInventoryService, useValue: { items: signal([]), loaded: signal(true), error: signal(null), load: () => Promise.resolve() } },
    { provide: HangarService, useValue: { ships: signal([]), error: signal(null), loadAll: () => Promise.resolve() } },
    { provide: ActivatedRoute, useValue: { data: of({ page }), snapshot: { data: { page }, fragment: null } } },
  ];
}

describe('hq-routes page helpers (routed pages)', () => {
  it('orders the pages as the tabs: Lager, Planen, Jetzt, Statistik after Start', () => {
    expect([...HQ_PAGES]).toEqual(['start', 'inventar', 'planen', 'jetzt', 'statistik']);
  });

  it('builds a real route per page; Start is /hq', () => {
    expect(hqPageHref('start')).toBe('/hq');
    expect(hqPageHref('inventar')).toBe('/hq/lager');
    expect(hqPageHref('jetzt')).toBe('/hq/jetzt');
    expect(hqPage('planen')).toEqual({ commands: ['/hq/planen'], fragment: undefined });
    expect(hqEinsatzHref('e 1')).toBe('/hq/planen?einsatz=e%201');
    expect(hqStockLink({ tab: 'hangar' })).toEqual({ commands: ['/hq/lager'], fragment: undefined, queryParams: { bestand: 'hangar' } });
    expect(hqPageOfSegment('lager')).toBe('inventar');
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
  it('is six real anchors with hotkeys 1-4 and the running Nachschub count on Planen', () => {
    TestBed.configureTestingModule({ providers: providers() });
    const f = TestBed.createComponent(HqNavComponent);
    f.componentRef.setInput('active', 'jetzt');
    f.detectChanges();
    const links = Array.from((f.nativeElement as HTMLElement).querySelectorAll('a.tab'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/hq', '/hq/lager', '/hq/planen', '/hq/jetzt', '/hq/statistik', '/hq/spots']);
    expect(links.map((a) => a.getAttribute('aria-keyshortcuts'))).toEqual([null, '1', '2', '3', '4', null]);
    expect(links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href'))).toEqual(['/hq/jetzt']);
    expect(links[2].querySelector('.n')?.textContent?.trim()).toBe('1');
  });
});

describe('HqPageFrameComponent', () => {
  function mount(page: string) {
    TestBed.configureTestingModule({ providers: providers(true, page) });
    TestBed.overrideComponent(HqPageFrameComponent, {
      set: { imports: [TranslatePipe, PageHeaderComponent, HqNavComponent, StockStub, PlanStub, NowStub, StatsStub, SpotsStub, TickerStub] },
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
    expect(el.querySelector('sc-hq-nav a[aria-current="page"]')?.getAttribute('href')).toBe('/hq/planen');
    expect(el.querySelector('sc-hq-plan')).not.toBeNull();
    expect(TestBed.inject(ShellChromeService).hqPage()).toBe('planen');
  });

  it('hosts Spots in the same frame without an HQ page of the chrome', () => {
    const f = mount('spots');
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('sc-hq-spots')).not.toBeNull();
    expect(el.querySelector('h1')?.textContent).toContain('hq.spots.title');
    expect(TestBed.inject(ShellChromeService).hqPage()).toBeNull();
  });

  it('a page asked for from code is a router navigation (one history entry), with the route focus on Planen', () => {
    mount('jetzt');
    const router = TestBed.inject(Router);
    const go = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const nav = TestBed.inject(HqPageNavService);
    nav.routeFocus.set({ id: 'e1' });
    nav.open('planen');
    expect(go).toHaveBeenCalledWith(['/hq/planen'], { queryParams: { einsatz: 'e1' } });
  });
});
