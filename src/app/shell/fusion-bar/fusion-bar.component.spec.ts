import { ChangeDetectionStrategy, Component, TemplateRef, input, output, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { BetaService } from '../../core/beta.service';
import { LayoutService } from '../../core/layout/layout.service';
import type { PageLayout } from '../../core/layout/page-layout';
import { SameRouteRefreshService } from '../../core/same-route-refresh.service';
import { FusionBarComponent } from './fusion-bar.component';
import { FusionSearchComponent } from './fusion-search.component';
import { ShellChromeService } from './shell-chrome.service';
import { DOCK_SCROLL_PX } from './fusion-bar.model';

@Component({ selector: 'sc-fusion-search', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: '<ng-content />' })
class FusionSearchStub {
  readonly placement = input<'top' | 'bottom'>('top');
  readonly compact = input(false);
  readonly demo = input(false);
  readonly openChange = output<boolean>();
}

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-template #tb><div class="tool-row">FILTERS</div></ng-template>',
})
class ToolbarHost {
  readonly tb = viewChild.required<TemplateRef<unknown>>('tb');
}

@Component({ standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: '' })
class Blank {}

describe('FusionBarComponent', () => {
  const layout = signal<PageLayout>('tool');

  async function setup(url: string) {
    TestBed.configureTestingModule({
      imports: [FusionBarComponent, ToolbarHost],
      providers: [
        provideTranslateService(),
        provideRouter([{ path: '**', component: Blank }]),
        { provide: LayoutService, useValue: { layout, track: () => 'wide' } },
        { provide: RoleService, useValue: { isAdmin: signal(false), isCollaborator: signal(false) } },
        { provide: SameRouteRefreshService, useValue: { request: () => true } },
        {
          provide: BetaService,
          useValue: { state: signal({ verse: true, codex: true, shell: true }), isEnabled: () => () => true },
        },
      ],
    });
    TestBed.overrideComponent(FusionBarComponent, {
      remove: { imports: [FusionSearchComponent] },
      add: { imports: [FusionSearchStub] },
    });
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(FusionBarComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the kind switch on a Codex tool page; its panel carries the seven kinds as real anchors', async () => {
    layout.set('tool');
    const fixture = await setup('/codex/index?kind=weapon');
    const el = fixture.nativeElement as HTMLElement;
    const sw = el.querySelector('.kindsw') as HTMLButtonElement;
    expect(sw.textContent).toContain('codex.kinds.weapon');
    expect(sw.closest('.plate .trail'), 'the switch is the path\'s last step, never a pill beside the field').not.toBeNull();
    expect(sw.getAttribute('aria-expanded')).toBe('false');
    sw.click();
    fixture.detectChanges();
    const kinds = Array.from(el.querySelectorAll('.fpanel .kindrow a.kind')) as HTMLAnchorElement[];
    expect(kinds.length).toBe(7);
    expect(kinds.every((a) => !!a.getAttribute('href'))).toBe(true);
    const active = kinds.filter((a) => a.classList.contains('active'));
    expect(active.length).toBe(1);
    expect(active[0].getAttribute('href')).toContain('kind=weapon');
    expect(active[0].getAttribute('aria-current')).toBe('page');
  });

  it('on a phone a Codex tool page without a toolbar still offers the filter button (the only way to its panel)', async () => {
    layout.set('tool');
    const fixture = await setup('/codex/fps');
    const el = fixture.nativeElement as HTMLElement;

    fixture.componentInstance.phone.set(false);
    fixture.detectChanges();
    expect(el.querySelector('.fbtn'), 'desktop: the kind switch opens the panel').toBeNull();

    fixture.componentInstance.phone.set(true);
    fixture.detectChanges();
    const btn = el.querySelector('.fbtn') as HTMLButtonElement;
    expect(btn, 'phone: the kind switch is hidden').not.toBeNull();
    btn.click();
    fixture.detectChanges();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('#sc-bar-panel')).not.toBeNull();
  });

  it('integrates the tool filters into the bar: tokens in the field, hit count, Filter button and the hanging panel', async () => {
    layout.set('tool');
    const fixture = await setup('/codex/index?kind=ship');
    const host = TestBed.createComponent(ToolbarHost);
    host.detectChanges();
    const chrome = TestBed.inject(ShellChromeService);
    const offTb = chrome.registerToolbar(host.componentInstance.tb());
    const removed: string[] = [];
    let resets = 0;
    const offF = chrome.registerFilters({}, () => ({
      count: 212,
      kindTotal: 368,
      tokens: [
        { id: 'manufacturer', labelKey: 'codex.filters.manufacturer', value: 'Aegis', remove: () => removed.push('manufacturer') },
      ],
      reset: () => resets++,
    }));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.kindsw i')?.textContent).toContain('368');
    expect(el.querySelector('sc-fusion-search .count')?.textContent, 'the count sits inside the field').toContain('fusionBar.hits');
    expect(el.querySelector('sc-fusion-search .tok .tok-v')?.textContent).toContain('Aegis');
    (el.querySelector('.tok-x') as HTMLButtonElement).click();
    expect(removed).toEqual(['manufacturer']);

    const fbtn = el.querySelector('.fbtn') as HTMLButtonElement;
    expect(fbtn.querySelector('i')?.textContent).toContain('1');
    expect(fbtn.getAttribute('aria-label'), 'a phone hides the word, the name stays').toBe('fusionBar.filters 1');
    fbtn.click();
    fixture.detectChanges();
    expect(fbtn.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('.cap')?.classList).toContain('open');
    expect(el.querySelector('.fpanel .fcols .tool-row')?.textContent).toContain('FILTERS');
    (el.querySelector('.fpanel .freset') as HTMLButtonElement).click();
    expect(resets).toBe(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el.querySelector('.fpanel')).toBeNull();
    offF();
    offTb();
    fixture.detectChanges();
    expect(el.querySelector('.fbtn')).toBeNull();
    expect(el.querySelector('.tok')).toBeNull();
  });

  it('plate (brandcrumb): the brand name on line one, the path as real anchors on line two', async () => {
    layout.set('content');
    const fixture = await setup('/codex/ship/AEGS_Avenger');
    TestBed.inject(ShellChromeService).publishCrumbs({}, {
      crumbs: [
        { labelKey: 'nav.codex', link: ['/codex'] },
        { label: 'Schiffe', link: ['/codex', 'index'], queryParams: { kind: 'ship' } },
      ],
      title: 'Avenger Stalker',
    });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.plate .cat')?.textContent).toContain('Verse Companion');
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.plate .trail a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/codex', '/codex/index?kind=ship']);
    const path = Array.from(el.querySelectorAll('.plate .trail li')).map((li) => li.textContent?.trim());
    expect(path).toEqual(['nav.codex', 'Schiffe', 'Avenger Stalker']);
    expect(el.querySelector('.plate .trail .here')?.getAttribute('aria-current')).toBe('page');
    expect(el.querySelector('.blogo')?.getAttribute('href')).toBe('/verse');
    // No page title row, filter hint, patch chip or main-menu switching in the subheader.
    expect(el.querySelector('.seg, .menu, .nav, .kindsw')).toBeNull();
  });

  it('on a main page the condense follows the scroll: staged at the top, half docked half way, docked past the distance', async () => {
    layout.set('cinematic');
    const fixture = await setup('/verse');
    const chrome = TestBed.inject(ShellChromeService);
    const el = fixture.nativeElement as HTMLElement;
    const bar = fixture.componentInstance;
    expect(el.getAttribute('data-mode')).toBe('stage');
    expect(el.querySelector('sc-fusion-search')).not.toBeNull();
    // Logo slot and plate stay mounted while staged (collapsed and inert), so docking can grow them.
    expect(el.querySelector('.blogo')?.hasAttribute('inert')).toBe(true);
    expect(el.querySelector('.plate')?.hasAttribute('inert')).toBe(true);
    expect(chrome.stageSearch()).toBe('stage');

    bar.onScroll(DOCK_SCROLL_PX / 2);
    fixture.detectChanges();
    expect(el.getAttribute('data-mode')).toBe('docked');
    expect(el.classList).toContain('condensing');
    expect(chrome.dockProgress).toBeCloseTo(0.5, 5);
    expect(chrome.dockFull(), 'not landed yet').toBe(false);
    expect(el.querySelector('.account')?.classList).toContain('pending');

    bar.onScroll(DOCK_SCROLL_PX + 40);
    fixture.detectChanges();
    expect(el.getAttribute('data-mode')).toBe('docked');
    expect(el.classList).not.toContain('condensing');
    expect(el.querySelector('.plate .cat')?.textContent).toContain('Verse Companion');
    expect(el.querySelector('.plate .trail')?.textContent).toContain('nav.verse');
    expect(chrome.stageSearch()).toBe('docked');
    expect(chrome.dockProgress).toBe(1);
    expect(chrome.dockFull()).toBe(true);
    expect(el.classList).toContain('settled');
    expect(el.querySelector('.account')?.classList).not.toContain('pending');

    // Reversible mid-scroll: no hysteresis band, the same depth gives the same state.
    bar.onScroll(DOCK_SCROLL_PX / 4);
    fixture.detectChanges();
    expect(chrome.dockProgress).toBeCloseTo(0.25, 5);
    expect(chrome.dockFull()).toBe(false);
    expect(el.getAttribute('data-mode')).toBe('docked');
    bar.onScroll(0);
    fixture.detectChanges();
    expect(el.getAttribute('data-mode')).toBe('stage');
    expect(chrome.stageSearch()).toBe('stage');
    expect(chrome.dockProgress).toBe(0);
  });

  it('a page that pins the bar keeps it on a content page while scrolling down, and lets it slide once released', async () => {
    layout.set('content');
    const fixture = await setup('/codex/ship/RSI_Constellation_Andromeda');
    const chrome = TestBed.inject(ShellChromeService);
    const bar = fixture.componentInstance;
    const release = chrome.pinBar();
    fixture.detectChanges();
    for (let y = 0; y <= 2000; y += 100) bar.onScroll(y);
    expect(bar.hidden()).toBe(false);
    release();
    release(); // idempotent: a second call never drops someone else's pin
    expect(chrome.barPinned()).toBe(false);
    for (let y = 2000; y <= 4000; y += 100) bar.onScroll(y);
    expect(bar.hidden()).toBe(true);
  });

  it('folds the trail by width: the whole path while it fits, first · … · last as soon as it does not', async () => {
    layout.set('content');
    const fixture = await setup('/codex/ship/RSI_Constellation_Andromeda');
    document.body.appendChild(fixture.nativeElement);
    const chrome = TestBed.inject(ShellChromeService);
    const el = fixture.nativeElement as HTMLElement;
    const parts = () => Array.from(el.querySelectorAll('.plate .trail > ol > li')).map((li) => li.textContent?.trim());
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      fixture.componentInstance.measureTrail();
      fixture.detectChanges();
    };
    // Three short parts: they fit, nothing folds (the old rule folded only past three).
    const off = chrome.publishCrumbs({}, {
      crumbs: [{ labelKey: 'nav.codex', link: ['/codex'] }, { label: 'Schiffe', link: ['/codex', 'index'] }],
      title: 'Andromeda',
    });
    await settle();
    expect(parts()).toEqual(['nav.codex', 'Schiffe', 'Andromeda']);
    expect(fixture.componentInstance.trailFolded()).toBe(false);
    off();
    // Same count, a title too long for the plate: the middle folds, first and last stay.
    const off2 = chrome.publishCrumbs({}, {
      crumbs: [{ labelKey: 'nav.codex', link: ['/codex'] }, { label: 'Schiffe', link: ['/codex', 'index'] }],
      title: 'RSI Constellation Andromeda Best In Show Edition 2956',
    });
    await settle();
    const w = (sel: string) => Math.round(el.querySelector(sel)?.getBoundingClientRect().width ?? -1);
    const dims = `nav ${w('.plate .trail')} · whole path ${w('.trail-measure')} · cap ${w('.cap')} · plate ${w('.plate')}`;
    expect(parts()[0], dims).toBe('nav.codex');
    expect(parts()[1], dims).toContain('…');
    expect(parts()[2]).toBe('RSI Constellation Andromeda Best In Show Edition 2956');
    expect(fixture.componentInstance.trailFolded()).toBe(true);
    // The full path stays in the tooltip source and the screen-reader text.
    expect(el.querySelector('.plate .trail .fold .sr-only')?.textContent).toContain('Schiffe');
    off2();
    el.remove();
  });

  it('the docked search has no width cap, with or without a toolbar (same width on every page)', async () => {
    layout.set('content');
    const fixture = await setup('/verse/news');
    // A fixture created later resets TestBed's root elements: build the toolbar host first.
    const host = TestBed.createComponent(ToolbarHost);
    host.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.classList).not.toContain('tools');
    expect(getComputedStyle(el.querySelector('.search')!).maxWidth).toBe('none');
    const off = TestBed.inject(ShellChromeService).registerToolbar(host.componentInstance.tb());
    fixture.detectChanges();
    expect(el.classList).toContain('tools');
    expect(getComputedStyle(el.querySelector('.search')!).maxWidth).toBe('none');
    off();
    el.remove();
  });

  it('autofocus: never on an HQ page, whose digits 1 to 4 are page hotkeys (a caret in the field would swallow them)', async () => {
    layout.set('content');
    for (const url of ['/hq/now', '/hq/storage?bestand=inventar', '/hq/plan', '/hq/stats']) {
      const fixture = await setup(url);
      const bar = fixture.componentInstance;
      const spy = vi.fn().mockName('autofocus').mockReturnValue(true);
      (bar as unknown as { searchCmp: () => unknown }).searchCmp = () => ({ autofocus: spy });
      bar.autofocusSearch();
      expect(spy).not.toHaveBeenCalled();
      expect(bar.autofocused()).toBe(false);
      TestBed.resetTestingModule();
    }
  });

  it('autofocus: never while the field stands on a stage, never on a coarse pointer', async () => {
    layout.set('cinematic');
    const fixture = await setup('/verse');
    const bar = fixture.componentInstance;
    const spy = vi.fn().mockName('autofocus').mockReturnValue(true);
    (bar as unknown as { searchCmp: () => unknown }).searchCmp = () => ({ autofocus: spy });
    expect(bar.mode()).toBe('stage');
    bar.autofocusSearch();
    expect(spy).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    layout.set('content');
    const sub = await setup('/verse/news');
    const subBar = sub.componentInstance;
    const spy2 = vi.fn().mockName('autofocus').mockReturnValue(true);
    (subBar as unknown as { searchCmp: () => unknown }).searchCmp = () => ({ autofocus: spy2 });
    const fine = matchMedia('(pointer: fine)').matches && !matchMedia('(pointer: coarse)').matches;
    subBar.autofocusSearch();
    if (fine) {
      expect(spy2).toHaveBeenCalled();
      expect(subBar.autofocused()).toBe(true);
      // The first key inside the bar ends the autofocus state (the bar may stay while in use).
      subBar.onBarInteract();
      expect(subBar.autofocused()).toBe(false);
    } else {
      expect(spy2).not.toHaveBeenCalled();
    }
  });

  it('is docked from the start on a sub-page, its back link leading to the area root without crumbs', async () => {
    layout.set('cinematic');
    const fixture = await setup('/verse/news');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.getAttribute('data-mode')).toBe('hub');
    expect(el.querySelector('.plate .trail')?.textContent).toContain('nav.verse');
    expect(el.querySelector('sc-fusion-search')).not.toBeNull();
  });
});
