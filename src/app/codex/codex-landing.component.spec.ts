import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexLandingComponent, ROTATION_MS } from './codex-landing.component';
import { CodexLandingDataService } from './landing/codex-landing-data.service';
import { LandingCodex, LandingItem, LandingPaint, PatchSummaryView } from './landing/codex-landing-data.types';
import { BetaService } from '../core/beta.service';
import { CodexService } from './codex.service';
import { CLAIM_MS } from './landing/codex-landing-claims';
import { useViewport } from '../testing/viewport';
import { fakeSupabase } from '../testing/fake-supabase';

function item(over: Partial<LandingItem> & { className: string; category: LandingItem['category'] }): LandingItem {
  const kind = over.category === 'component' ? 'component' : over.category === 'armor' ? 'item' : 'weapon';
  return {
    kind,
    name: over.className,
    eyebrow: { manufacturer: 'Behring', descriptor: null },
    detailRoute: ['/codex', kind, over.className],
    imageUrl: null,
    previewUrl: null,
    overview: [
      { id: 'type', value: 'Rifle' },
      { id: 'size', value: null },
      { id: 'manufacturer', value: 'Behring' },
    ],
    topValues: [
      { key: 'weaponParams.damage', value: 42, unit: null },
      { key: 'weaponParams.fireRate', value: 600, unit: null },
      { key: 'weaponParams.range', value: 80, unit: null },
      { key: 'weaponParams.ammo', value: 30, unit: null },
    ],
    ...over,
  };
}

function paint(i: number): LandingPaint {
  return {
    id: `p${i}`,
    name: `Paint ${i}`,
    imageUrl: `https://media.example.com/p${i}.jpg`,
    rsiUrl: `https://robertsspaceindustries.com/paint/${i}`,
    recencyAt: '2026-10-01T00:00:00Z',
    isNew: i === 1,
  };
}

class FakeData {
  readonly error = signal<string | null>(null);
  readonly summary = signal<PatchSummaryView | null>(null);
  readonly patchSummary = computed(() => this.summary());
  readonly unread = signal(false);
  readonly newsUnread = computed(() => this.unread());
  items: LandingItem[] = [];
  paintList: LandingPaint[] = [];
  markNewsSeen = vi.fn().mockName('markNewsSeen');
  itemByClass = vi.fn().mockName('itemByClass').mockImplementation(async (category: LandingItem['category'], className: string) =>
    item({ category, className, name: 'Picked ' + className, fresh: true }));
  rotationItems = vi.fn().mockName('rotationItems').mockImplementation(async () => this.items);
  news: LandingCodex = {
    patch: '4.3',
    categories: [
      {
        category: 'fpsWeapon',
        count: 12,
        entries: [
          { id: 'BEHR_Rifle', name: 'BEHR_Rifle', route: ['/codex', 'weapon', 'BEHR_Rifle'], announced: false },
          { id: 'KSAR_Smg', name: 'Karna SMG', route: ['/codex', 'weapon', 'KSAR_Smg'], announced: false },
        ],
        announced: 0,
      },
      { category: 'armor', count: 8, entries: [], announced: 0 },
      { category: 'component', count: 31, entries: [], announced: 0 },
      {
        category: 'ship',
        count: 14,
        entries: [{ id: 'polaris', name: 'RSI Polaris', route: ['/codex', 'upcoming', 'polaris'], announced: true }],
        announced: 1,
      },
    ],
  };
  codexNews = vi.fn().mockName('codexNews').mockImplementation(async () => this.news);
  paintsFor = vi.fn().mockName('paintsFor').mockImplementation(async () => this.paintList);
  loadPatchSummary = vi.fn().mockName('loadPatchSummary').mockImplementation(async () => this.summary());
}

describe('CodexLandingComponent', () => {
  let data: FakeData;
  let fixture: ComponentFixture<CodexLandingComponent>;
  let el: HTMLElement;

  function setup(items: LandingItem[]): void {
    data = new FakeData();
    data.items = items;
    TestBed.configureTestingModule({
      imports: [CodexLandingComponent],
      providers: [
        fakeSupabase().provider,
        provideRouter([]),
        provideTranslateService(),
        { provide: CodexLandingDataService, useValue: data },
        { provide: CodexService, useValue: { silhouette: async () => null } },
        { provide: BetaService, useValue: { isEnabled: () => signal(true) } },
      ],
    });
    fixture = TestBed.createComponent(CodexLandingComponent);
    fixture.componentInstance.still.set(false);
    fixture.componentInstance.hidden.set(false);
    el = fixture.nativeElement as HTMLElement;
  }

  function settle(): void {
    tick();
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  const three = () => [
    item({ category: 'fpsWeapon', className: 'BEHR_Rifle' }),
    item({ category: 'armor', className: 'CDS_Heavy_Core' }),
    item({ category: 'component', className: 'POWR_S2' }),
  ];

  const piece = () => el.querySelector<HTMLElement>('.piece:not(.leaving)')!;

  it('renders hero, Kennung + hologram without links, Codex list with keybindings last and nothing removed coming back', fakeAsync(() => {
    setup(three());
    settle();
    expect(el.querySelector('h1')).not.toBeNull();
    expect(el.querySelector('[scStageSearch]')).not.toBeNull();
    // The table only shows: the way to the page is the data sheet's button.
    expect(piece().querySelector('a.k-name, a.holo, a.c-value')).toBeNull();
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('sc-codex-landing-codex-pane a'));
    expect(links[links.length - 1].getAttribute('href')).toBe('/codex/keybinds');
    // The tool pages sit above the keybindings: refinery reference, commodity prices (r9-d-table), trade routes (r10-d-place).
    expect(links[links.length - 2].getAttribute('href')).toBe('/codex/trade-routes');
    expect(links[links.length - 2].classList.contains('keys')).toBe(true);
    expect(links[links.length - 3].getAttribute('href')).toBe('/codex/commodities');
    expect(links[links.length - 4].getAttribute('href')).toBe('/codex/refinery');
    expect(el.querySelector<HTMLAnchorElement>('sc-codex-landing-values-pane a.go')!.getAttribute('href')).toBe('/codex/weapon/BEHR_Rifle');
    // Removed parts (round 4: no filmstrip, no Datenkarte; brief A9 earlier).
    for (const sel of ['sc-codex-landing-filmstrip', 'sc-codex-landing-card', 'sc-codex-stage', 'sc-codex-compare-tray', 'sc-upcoming-teaser']) {
      expect(el.querySelector(sel), sel).toBeNull();
    }
    flush();
  }));

  it('rotates every ROTATION_MS, holds on a Codex row click and resumes on the second click', fakeAsync(() => {
    setup(three());
    settle();
    const cmp = fixture.componentInstance;
    expect(cmp.active()).toBe(0);
    tick(ROTATION_MS);
    fixture.detectChanges();
    expect(cmp.active()).toBe(1);
    expect(cmp.switchNo()).toBe(1);

    const rows = () => el.querySelectorAll<HTMLButtonElement>('sc-codex-landing-codex-pane button.tab');
    rows()[2].click();
    fixture.detectChanges();
    expect(cmp.active()).toBe(2);
    expect(cmp.held()).toBe(true);
    expect(rows()[2].getAttribute('aria-pressed')).toBe('true');
    tick(ROTATION_MS * 2);
    fixture.detectChanges();
    expect(cmp.active(), 'held').toBe(2);

    rows()[2].click();
    fixture.detectChanges();
    expect(cmp.held()).toBe(false);
    expect(cmp.active()).toBe(0);
    discardPeriodicTasks();
    flush();
  }));

  it('Codex list: counts per category, the item on the table marked, search link and "Alle" filter', fakeAsync(() => {
    setup(three());
    settle();
    const pane = el.querySelector<HTMLElement>('sc-codex-landing-codex-pane')!;
    expect(pane.querySelector('.ph')!.textContent).toContain('codex.landing.codex.title');
    expect(pane.querySelectorAll('.tabs .tab').length).toBe(4);
    const open = pane.querySelector<HTMLElement>('.open')!;
    const entries = Array.from(open.querySelectorAll<HTMLAnchorElement>('.new a.ent'));
    // Only the active category's items (#446): the two FPS weapons, never the announced ship of the ships tab.
    expect(entries.map((a) => a.getAttribute('href'))).toEqual(['/codex/weapon/BEHR_Rifle', '/codex/weapon/KSAR_Smg']);
    expect(entries[0].closest('li')!.classList).toContain('table');
    expect(entries[0].querySelector('.here')).not.toBeNull();
    // The highlight marks the entry on the table; the words stay for assistive tech only (#413).
    expect(entries[0].querySelector('.here')!.classList).toContain('sc-sr-only');
    expect(entries[1].querySelector('.here')).toBeNull();
    expect(pane.querySelector('a.more')!.getAttribute('href'), 'the count of new entries opens exactly those (#569)').toBe('/codex/index?kind=weapon&weaponClass=FPS&fresh=new');
    expect(pane.querySelector<HTMLAnchorElement>('a.all')!.getAttribute('href')).toBe('/codex/index?kind=weapon&weaponClass=FPS');
    flush();
  }));

  it('ships: announced entries carry the tag', fakeAsync(() => {
    const ship = item({ category: 'fpsWeapon', className: 'AEGS_Gladius', imageUrl: null });
    setup([{ ...ship, category: 'ship', kind: 'ship', detailRoute: ['/codex', 'ship', 'AEGS_Gladius'] }]);
    settle();
    const open = el.querySelector<HTMLElement>('sc-codex-landing-codex-pane .open')!;
    const entries = Array.from(open.querySelectorAll<HTMLAnchorElement>('.new a.ent'));
    // The item on the table leads, the announced ship follows with its tag.
    expect(entries[0].getAttribute('href')).toBe('/codex/ship/AEGS_Gladius');
    expect(entries[1].querySelector('.soon')).not.toBeNull();
    expect(entries[1].getAttribute('href')).toBe('/codex/upcoming/polaris');
    flush();
  }));

  const entries = () => Array.from(el.querySelectorAll<HTMLAnchorElement>('sc-codex-landing-codex-pane .new a.ent'));

  it('B2.1/B2.2: a plain left click puts the entry on this pages table and holds it; the arrow and modified clicks open the subpage', fakeAsync(() => {
    setup(three());
    settle();
    const cmp = fixture.componentInstance;
    const second = entries()[1];
    const arrow = second.parentElement!.querySelector<HTMLAnchorElement>('a.go')!;
    expect(second.getAttribute('href')).toBe('/codex/weapon/KSAR_Smg');
    expect(arrow.getAttribute('href')).toBe('/codex/weapon/KSAR_Smg');

    // Swallowed on window, after every page listener has seen it: an unprevented Ctrl+click would open a real tab (new-tab-guard.spec.ts).
    let leftToBrowser = false;
    const swallow = (ev: Event) => {
      leftToBrowser = !ev.defaultPrevented;
      ev.preventDefault();
    };
    window.addEventListener('click', swallow);
    second.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    window.removeEventListener('click', swallow);
    expect(leftToBrowser, 'Ctrl+click falls through to the anchor').toBe(true);
    expect(cmp.picked()).toBeNull();

    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    second.dispatchEvent(plain);
    settle();
    expect(plain.defaultPrevented).toBe(true);
    expect(data.itemByClass).toHaveBeenCalledWith('fpsWeapon', 'KSAR_Smg');
    expect(cmp.current()!.className).toBe('KSAR_Smg');
    expect(cmp.held()).toBe(true);
    expect(piece().querySelector('.k-name')!.textContent).toContain('Picked KSAR_Smg');
    tick(ROTATION_MS * 2);
    expect(cmp.current()!.className, 'held').toBe('KSAR_Smg');
    // The category tab again resumes the rotation: the picked entry gives way.
    el.querySelector<HTMLButtonElement>('sc-codex-landing-codex-pane button.tab.on')!.click();
    fixture.detectChanges();
    expect(cmp.picked()).toBeNull();
    expect(cmp.held()).toBe(false);
    discardPeriodicTasks();
    flush();
  }));

  it('B2.3: an announced ship stands on the table with name and icon only, no values; its arrow opens the upcoming page', fakeAsync(() => {
    const ship = item({ category: 'fpsWeapon', className: 'AEGS_Gladius' });
    setup([{ ...ship, category: 'ship', kind: 'ship', detailRoute: ['/codex', 'ship', 'AEGS_Gladius'] }]);
    settle();
    const cmp = fixture.componentInstance;
    const soon = entries().find((a) => a.querySelector('.soon'))!;
    expect(soon.parentElement!.querySelector('a.go')!.getAttribute('href')).toBe('/codex/upcoming/polaris');
    soon.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    settle();
    expect(data.itemByClass).not.toHaveBeenCalled();
    expect(cmp.current()!.announced).toBe(true);
    expect(cmp.held()).toBe(true);
    expect(piece().querySelector('.k-name')!.textContent).toContain('RSI Polaris');
    expect(piece().querySelectorAll('.call').length, 'no values').toBe(0);
    expect(piece().querySelector('.sil sc-codex-icon'), 'category icon').not.toBeNull();
    expect(piece().querySelector('.k-eye')!.textContent).toContain('codex.landing.holo.announced');
    discardPeriodicTasks();
    flush();
  }));

  it('B2.4: the category bar shows the active category with its name, the others icon only', fakeAsync(() => {
    setup(three());
    settle();
    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('sc-codex-landing-codex-pane .tabs .tab'));
    expect(tabs.length).toBe(4);
    expect(tabs.filter((t) => t.querySelector('.nm')).length).toBe(1);
    expect(el.querySelector('sc-codex-landing-codex-pane .tab.on .nm')).not.toBeNull();
    expect(tabs.every((t) => !!t.getAttribute('aria-label'))).toBe(true);
    flush();
  }));

  it('callouts only for values with an anchor; the rest becomes bars', fakeAsync(() => {
    const ship = item({
      category: 'fpsWeapon',
      className: 'AEGS_Gladius',
      topValues: [
        { key: 'flight.scmSpeed', value: 220, unit: 'm/s', classAvg: 200, classMax: 300, higherIsBetter: true },
        { key: 'hull.hp', value: 4300, unit: 'hp', classAvg: 5000, classMax: 9000, higherIsBetter: true },
      ],
    });
    setup([{ ...ship, category: 'ship', kind: 'ship', detailRoute: ['/codex', 'ship', 'AEGS_Gladius'] }]);
    settle();
    const calls = piece().querySelectorAll('.call');
    expect(calls.length).toBe(1);
    expect(calls[0].querySelector('a')).toBeNull();
    expect(calls[0].querySelector('.c-cmp.worse'), 'worse than its class').not.toBeNull();
    expect(piece().querySelectorAll('.leaders path').length).toBe(1);
    // The data sheet lists every value (its own first, then the callout ones) as plain rows, no bars.
    const rows = el.querySelectorAll('sc-codex-landing-values-pane .row');
    expect(rows.length).toBe(2);
    expect(rows[0].classList.contains('callout')).toBe(false);
    expect(el.querySelector('sc-codex-landing-values-pane .bar')).toBeNull();
    flush();
  }));

  it('paint chips: three, then "+ N" that expands; a chip opens the RSI image and holds the rotation', fakeAsync(() => {
    const ship = item({ category: 'fpsWeapon', className: 'X' });
    setup([
      { ...ship, category: 'ship', kind: 'ship', detailRoute: ['/codex', 'ship', 'X'] },
      item({ category: 'armor', className: 'CDS_Heavy_Core' }),
    ]);
    data.paintList = [1, 2, 3, 4, 5, 6].map(paint);
    settle();
    const cmp = fixture.componentInstance;
    let chips = Array.from(piece().querySelectorAll<HTMLButtonElement>('.chip'));
    expect(chips.length).toBe(4);
    expect(chips[3].classList).toContain('more');
    expect(chips[3].textContent).toContain('+ 3');
    chips[1].click();
    fixture.detectChanges();
    expect(piece().querySelector<HTMLImageElement>('.pv img')!.src).toContain('p2.jpg');
    expect(cmp.paintOpen()).toBe(true);
    tick(ROTATION_MS * 2);
    expect(cmp.active(), 'held while the preview is open').toBe(0);
    chips = Array.from(piece().querySelectorAll<HTMLButtonElement>('.chip'));
    chips[3].click();
    fixture.detectChanges();
    expect(piece().querySelectorAll('.chip:not(.more)').length).toBe(6);
    piece().querySelector<HTMLButtonElement>('.pv-x')!.click();
    fixture.detectChanges();
    expect(cmp.paintOpen()).toBe(false);
    tick(ROTATION_MS);
    expect(cmp.active()).toBe(1);
    discardPeriodicTasks();
    flush();
  }));

  it('hero claims: seven per category, CLAIM_MS each while the category stays, paused on hover', fakeAsync(() => {
    setup([item({ category: 'fpsWeapon', className: 'BEHR_Rifle' })]);
    settle();
    const cmp = fixture.componentInstance;
    expect(cmp.claims().length).toBe(7);
    expect(cmp.claimIndex()).toBe(0);
    tick(CLAIM_MS);
    fixture.detectChanges();
    expect(cmp.claimIndex()).toBe(1);
    el.querySelector<HTMLElement>('.hero')!.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    tick(CLAIM_MS * 2);
    expect(cmp.claimIndex(), 'paused while hovered').toBe(1);
    el.querySelector<HTMLElement>('.hero')!.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    tick(CLAIM_MS);
    expect(cmp.claimIndex()).toBe(2);
    cmp.still.set(true);
    fixture.detectChanges();
    tick(CLAIM_MS * 2);
    expect(cmp.claimIndex(), 'reduced motion stands still').toBe(2);
    discardPeriodicTasks();
    flush();
  }));

  it('hero claims also roll every CLAIM_MS while the rotation runs (cx-claims)', fakeAsync(() => {
    setup(three());
    settle();
    const cmp = fixture.componentInstance;
    expect(cmp.paused(), 'rotation runs').toBe(false);
    expect(cmp.claimIndex()).toBe(0);
    tick(CLAIM_MS);
    fixture.detectChanges();
    expect(cmp.active(), 'still the first category').toBe(0);
    expect(cmp.claimIndex(), 'claim advanced during rotation').toBe(1);
    tick(ROTATION_MS - CLAIM_MS);
    fixture.detectChanges();
    expect(cmp.active()).toBe(1);
    expect(cmp.claimIndex(), 'next category starts on its own cursor').toBe(0);
    tick(CLAIM_MS);
    fixture.detectChanges();
    expect(cmp.claimIndex()).toBe(1);
    discardPeriodicTasks();
    flush();
  }));
  it('renders an error state with retry instead of the empty state', fakeAsync(() => {
    setup([]);
    data.error.set('errors.codex.load.network');
    settle();
    expect(el.querySelector('.err[role="alert"]')).not.toBeNull();
    expect(el.querySelector('.empty')).toBeNull();
    data.error.set(null);
    data.items = three();
    el.querySelector<HTMLButtonElement>('.err button')!.click();
    settle();
    expect(el.querySelector('.err')).toBeNull();
    expect(data.rotationItems).toHaveBeenCalledTimes(2);
    flush();
  }));

  it('shows News only with a summary, marks it seen on open', fakeAsync(() => {
    setup(three());
    settle();
    expect(el.querySelector('.news button')).toBeNull();
    data.summary.set({
      patchVersion: '4.3.1',
      lines: ['a', 'b'],
      generatedAt: null,
      patchNotesUrl: 'https://robertsspaceindustries.com/patch-notes',
      patchNotesIsThread: false,
    });
    data.unread.set(true);
    fixture.detectChanges();
    expect(el.querySelector('.news .dot')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('sc-codex-landing-news button')!.click();
    fixture.detectChanges();
    expect(data.markNewsSeen).toHaveBeenCalled();
    const link = el.querySelector<HTMLAnchorElement>('.pop a')!;
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
    expect(el.querySelectorAll('.pop li').length).toBe(2);
    flush();
  }));

  // #320: the landing takes the window's height (100dvh minus its offset), so the window is what
  // varies here, as on the real page. Forcing the landing's height apart from the window measured
  // a page that never exists (15 px off at 1280 × 800, while the live page at 1912 × 948 fits).
  for (const [w, h] of [[1280, 720], [1280, 800], [1366, 768], [1920, 1080]] as const) {
    describe(`at ${w} × ${h}`, () => {
      useViewport(w, h);

      it('#320: both side panes share the hologram box, also after a switch', fakeAsync(() => {
        setup(three());
        fixture.componentInstance.still.set(true);
        settle();
        const sheet = el.querySelector<HTMLElement>('sc-codex-landing-values-pane')!;
        const list = el.querySelector<HTMLElement>('sc-codex-landing-codex-pane')!;
        const check = (ctx: string): void => {
          const box = piece().querySelector<HTMLElement>('.holo')!.getBoundingClientRect();
          const r = sheet.getBoundingClientRect();
          const l = list.getBoundingClientRect();
          // The two side projectors are one size: same top, same bottom.
          expect(Math.abs(l.top - r.top), `${ctx}: list top ${l.top} vs sheet ${r.top}`).toBeLessThanOrEqual(1);
          expect(Math.abs(l.bottom - r.bottom), `${ctx}: list bottom ${l.bottom} vs sheet ${r.bottom}`).toBeLessThanOrEqual(1);
          // The data sheet's box fills its pane, so the box is as tall as its projector edge.
          const body = sheet.querySelector<HTMLElement>('.body')!.getBoundingClientRect();
          expect(Math.abs(body.top - r.top), `${ctx}: sheet box top ${body.top} vs pane ${r.top}`).toBeLessThanOrEqual(1);
          expect(Math.abs(body.bottom - r.bottom), `${ctx}: sheet box bottom ${body.bottom} vs pane ${r.bottom}`).toBeLessThanOrEqual(1);
          // Both start with the hologram box; they end with it unless the box is lower than a pane needs (320 px).
          expect(Math.abs(r.top - box.top), `${ctx}: top ${r.top} vs box ${box.top}`).toBeLessThanOrEqual(2);
          if (box.height >= 322) {
            expect(Math.abs(r.bottom - box.bottom), `${ctx}: bottom ${r.bottom} vs box ${box.bottom}`).toBeLessThanOrEqual(2);
          } else {
            expect(r.bottom, `${ctx}: bottom ${r.bottom} vs box ${box.bottom}`).toBeGreaterThanOrEqual(box.bottom - 2);
          }
        };
        check('first item');
        fixture.componentInstance.pick(2);
        settle();
        check('after a switch');
        flush();
        discardPeriodicTasks();
      }));
    });
  }
});
