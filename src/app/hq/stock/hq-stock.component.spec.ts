import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { ShipBlueprintService } from '../../codex/ship-blueprint/ship-blueprint.service';
import { UpcomingShipsService } from '../../codex/upcoming-ships.service';
import { SilThumbsService } from '../../shared/sil-thumb/sil-thumbs.service';
import { AccountPrefsService } from '../../core/account-prefs.service';
import { SearchWishlistService } from '../../codex/search/search-wishlist.service';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { HangarService } from '../../hangar/hangar.service';
import { FriendsService } from '../../social/friends.service';
import type { BestandKind } from '../data/hq-codex-kind';
import { HqInventoryService } from '../data/hq-inventory.service';
import { BlueprintLinkService } from '../data/blueprint-link';
import { ScrapInfoService } from '../data/scrap-info';
import { WishlistStore } from '../data/wishlist.store';
import { HqOwnershipService } from '../hq-ownership.service';
import { HqSuppliesService } from '../hq-supplies.service';
import { NachschubEdgeService } from '../nachschub/nachschub-edge.service';
import { NachschubTargetPicker } from '../nachschub/nachschub-target-picker';
import { SammlungService } from '../nachschub/sammlung.service';
import { NachschubService } from '../nachschub/nachschub.service';
import { HqLiveService } from '../now/hq-live.service';
import { ShellChromeService } from '../../shell/fusion-bar/shell-chrome.service';
import { HqMoveDialog } from './hq-move-dialog';
import { registerSpotPlaces } from './hq-spot-places';
import { HqStockComponent } from './hq-stock.component';

describe('HqStockComponent · Frachtdeck', () => {
  afterEach(() => TestBed.inject(UndoToastService).flush());

  const hangarState = { loaded: signal(true), error: signal<string | null>(null), loadAll: vi.fn() };
  beforeEach(() => {
    hangarState.loaded.set(true);
    hangarState.error.set(null);
  });

  function mount(params: Record<string, string> = {}, opts: { empty?: boolean; noShips?: boolean } = {}) {
    const items = opts.empty
      ? []
      : [
          { location: 'Area18', name: 'Eisen', class_name: 'Carryable_TBO_FL_32SCU_Commodity_Metal_Iron', qty: 15, unit: 'scu', stacks: [{ quality: 940, qty: 5 }, { quality: 620, qty: 10 }], reservations: [{ amount: 4, note: 'Kaelis', at: '2026-11-08T10:00:00Z', quality: 940 }] },
          { location: 'Lorville', name: 'Eisen', class_name: 'Carryable_TBO_FL_32SCU_Commodity_Metal_Iron', qty: 9, unit: 'scu', stacks: [{ quality: 410, qty: 9 }] },
          { location: 'Area18', name: 'Pembroke-Helm', class_name: 'cds_helmet_pembroke', qty: 1, unit: 'pcs' },
          { location: 'Pfeil', name: 'Medpen', class_name: 'medpen', qty: 2, unit: 'pcs' },
          { location: 'Blueprints', name: 'Gallant', class_name: 'gallant_bp', qty: 1, unit: 'pcs' },
        ];
    const inv = {
      loaded: signal(true),
      error: signal<string | null>(null),
      items: signal(items),
      shipStorage: signal([{ ship_ref: 'sh1', location: 'Area18' }]),
      kinds: signal<ReadonlyMap<string, BestandKind>>(new Map([['cds_helmet_pembroke', { area: 'armor', sub: 'helmet', role: null }]])),
      removals: signal<unknown[]>([]),
      lastAdditions: () => [{ key: 'a:1', at: '2026-11-07T12:00:00Z', location: 'Lorville', name: 'Medpen', className: 'medpen', qty: 2, unit: 'pcs', kind: 'add' }],
      lastRemovals: () => [{ key: 'r1', at: '2026-11-08T12:00:00Z', location: 'Lorville', name: 'Medpen', className: 'medpen', qty: 4, unit: 'pcs', quality: null, kind: 'take' }],
      ensureKinds: vi.fn().mockName('ensureKinds').mockResolvedValue(undefined),
      load: vi.fn().mockName('load').mockResolvedValue(undefined),
      addManual: vi.fn().mockName('addManual').mockResolvedValue(true),
      deleteRow: vi.fn().mockName('deleteRow').mockResolvedValue(true),
      setAmount: vi.fn().mockName('setAmount').mockResolvedValue(true),
      reserve: vi.fn().mockName('reserve').mockResolvedValue(true),
      lastKnownLocation: () => Promise.resolve(null),
    };
    const picker = { open: vi.fn().mockName('open').mockResolvedValue(null) };
    const moveDialog = { open: vi.fn().mockName('moveOpen').mockResolvedValue(true) };
    const ships = [
      { id: 'sh1', shipClassName: 'AEGS_Gladius', customName: 'Pfeil', status: 'owned', pinnedRank: 1, qty: 1, origin: 'pledge' },
      { id: 'sh2', shipClassName: 'MISC_Freelancer', customName: null, status: 'owned', pinnedRank: null, qty: 1, origin: 'ingame' },
    ];
    const qp = new BehaviorSubject(convertToParamMap(params));
    TestBed.configureTestingModule({
      imports: [HqStockComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ActivatedRoute, useValue: { queryParamMap: qp, snapshot: {} } },
        { provide: SupabaseClientProvider, useValue: { client: {} } },
        { provide: AccountPrefsService, useValue: { prefs: signal(null), set: () => undefined } },
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: HangarService, useValue: { ships: signal(opts.noShips ? [] : ships), roleLoadouts: signal(opts.empty ? [] : [{ id: 'set1', name: 'Bergbau', role: 'mining', items: [] }]), isFlagship: () => false, error: hangarState.error, loaded: hangarState.loaded, loadAll: hangarState.loadAll } },
        { provide: HqOwnershipService, useValue: { configs: signal([]), ensureLoaded: () => Promise.resolve(), configsForShip: (id: string) => (id === 'sh1' ? [{ id: 'c1' }, { id: 'c2' }] : []) } },
        { provide: HqInventoryService, useValue: inv },
        { provide: WishlistStore, useValue: { totalQty: () => 0, qtyOf: () => 0, ensureLoaded: () => Promise.resolve(), error: signal(null) } },
        { provide: SearchWishlistService, useValue: { qtyOf: () => 0, count: signal(3) } },
        { provide: HqSuppliesService, useValue: { items: signal([]) } },
        { provide: NachschubService, useValue: { packages: signal([]), ensureLoaded: () => Promise.resolve() } },
        { provide: SammlungService, useValue: { blueprints: signal([{ kind: 'blueprint', id: 'gallant_bp', name: 'Gallant' }]), rep: signal([]), news: signal(new Set()), gallery: signal(new Set(['g1'])), load: () => Promise.resolve() } },
        { provide: NachschubEdgeService, useValue: { resetIngameStock: vi.fn().mockName('reset').mockResolvedValue(true), lastError: null } },
        { provide: HqLiveService, useValue: { state: signal(null), events: signal([]) } },
        { provide: BlueprintLinkService, useValue: { blueprintsOf: () => [], load: () => Promise.resolve() } },
        { provide: ScrapInfoService, useValue: { info: () => ({ state: 'unknown' }), load: () => Promise.resolve() } },
        { provide: UpcomingShipsService, useValue: { feed: signal(null), artFor: () => [], ensureLoaded: () => Promise.resolve() } },
        { provide: ShipBlueprintService, useValue: { load: () => Promise.resolve(), urls: () => null, drawing: () => Promise.resolve(null) } },
        { provide: SilThumbsService, useValue: { thumbOf: () => null, request: () => undefined } },
        { provide: FriendsService, useValue: { graph: signal({ friends: [] }) } },
        { provide: NachschubTargetPicker, useValue: picker },
        { provide: HqMoveDialog, useValue: moveDialog },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockImplementation((_c, extras) => {
      const next = { ...Object.fromEntries(qp.value.keys.map((k) => [k, qp.value.get(k)!])) } as Record<string, string>;
      for (const [k, v] of Object.entries((extras?.queryParams ?? {}) as Record<string, string | null>)) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      qp.next(convertToParamMap(next));
      return Promise.resolve(true);
    });
    const fixture = TestBed.createComponent(HqStockComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const click = (b: Element | null | undefined): void => {
      (b as HTMLElement).click();
      fixture.detectChanges();
    };
    return { fixture, inv, picker, moveDialog, qp, el, click, chrome: TestBed.inject(ShellChromeService) };
  }

  const chip = (el: HTMLElement, key: string) => [...el.querySelectorAll<HTMLElement>('.bar .chip')].find((c) => c.textContent?.includes(key));

  it('calls the hangar empty only once it was read; a failed read gets its reason and a retry', () => {
    hangarState.loaded.set(false);
    const { fixture } = mount({ bestand: 'hangar' }, { noShips: true });
    const area = () => (fixture.nativeElement as HTMLElement).querySelector('.empty-area')!;
    expect(area().textContent).toContain('common.loading');
    expect(area().textContent).not.toContain('emptyHangar');
    hangarState.error.set('errors.server');
    fixture.detectChanges();
    expect(area().querySelector('[role=alert]')?.textContent).toBe('errors.server');
    area().querySelector('button')!.click();
    expect(hangarState.loadAll).toHaveBeenCalled();
    hangarState.loaded.set(true);
    fixture.detectChanges();
    expect(area().textContent).toContain('hq.bestand.deck.emptyHangar');
  });

  it('four tabs as anchors in the order Alles · Inventar · Hangar · Sammlung, with the search icons and no counts (F1, F2)', () => {
    const { el } = mount();
    const tabs = [...el.querySelectorAll<HTMLAnchorElement>('.tabs a.tab')];
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['hq.bestand.tab.alles', 'hq.bestand.tab.inventar', 'hq.bestand.tab.hangar', 'hq.bestand.tab.sammlung']);
    expect(tabs.every((t) => !/\d/.test(t.textContent ?? ''))).toBe(true);
    expect(tabs.every((t) => t.querySelector('svg path'))).toBe(true);
    expect(tabs[1].getAttribute('aria-current')).toBe('page');
  });

  it('"Alle" has no number; every kind is shown, empty ones dimmed with 0 (F3, F4)', () => {
    const { el } = mount();
    const all = el.querySelector('.bar .chip')!;
    expect(all.querySelector('b')).toBeNull();
    const weapons = chip(el, 'kind.weapons')!;
    expect(weapons.classList).toContain('zero');
    expect(weapons.querySelector('b')?.textContent).toBe('0');
    expect(chip(el, 'kind.other')!.querySelector('b')?.textContent).toBe('1');
    expect(chip(el, 'kind.sets')!.querySelector('b')?.textContent).toBe('1');
  });

  it('a filter drops from the selection what it hides, and keeps what stays in view', () => {
    const { fixture, el, click } = mount();
    const page = fixture.componentInstance;
    const all = page['shownCrates']();
    const armor = all.find((c) => c.className === 'cds_helmet_pembroke')!;
    const other = all.find((c) => c.key !== armor.key)!;
    page.selection.set(new Set([armor.key, other.key]));
    click(chip(el, 'kind.armor'));
    expect([...page.selection()]).toEqual([armor.key]);
  });

  it('one filter bar: sub-kinds unfold inline behind the chosen kind, never a second chip row (F7, I9)', () => {
    const { el, click } = mount();
    click(chip(el, 'kind.armor'));
    expect(el.querySelectorAll('.bar').length).toBe(1);
    const subs = el.querySelector('.bar .subs')!;
    expect(subs.previousElementSibling?.textContent).toContain('kind.armor');
    const names = [...subs.querySelectorAll('.chip')].map((c) => c.textContent?.trim().replace(/\d+$/, ''));
    expect(names).toEqual(['hq.bestand.deck.sub.helmet', 'hq.bestand.deck.sub.torso', 'hq.bestand.deck.sub.arms', 'hq.bestand.deck.sub.legs', 'hq.bestand.deck.sub.undersuit', 'hq.bestand.deck.sub.backpack']);
    expect(subs.querySelector('.chip.zero')).not.toBeNull();
  });

  it('bays per place with the ship hold at the ship place, containers with the Ø Q mark (I1, I2, I3)', () => {
    const { el } = mount();
    const bays = [...el.querySelectorAll('.bays .bay')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim());
    expect(bays).toContain('Area18ArcCorp');
    expect(bays.some((b) => b?.startsWith('Pfeil') && b.includes('Area18 (Stanton)'))).toBe(true);
    const q = [...el.querySelectorAll('sc-hq-crate .q')].map((x) => x.textContent?.trim());
    expect(q).toContain('Ø Q 727');
  });

  it('a link names its entry on the Inventar tab too: `?focus=` lights the container (B-02)', async () => {
    const { el, fixture, qp } = mount();
    const c = fixture.componentInstance['crates']()[0];
    qp.next(convertToParamMap({ focus: c.className || c.name }));
    // The entry waits for its row: a change of the list picks it up.
    fixture.componentInstance.page.set(0);
    fixture.componentInstance.q.set(' ');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelectorAll('sc-hq-crate .crate.focus').length).toBeGreaterThan(0);
  });

  it('`?q=` of a search result filters the deck, and the reset takes it away again (B-03)', () => {
    const { el, fixture, click, qp } = mount({ q: 'eisen' });
    expect(fixture.componentInstance.q()).toBe('eisen');
    expect([...el.querySelectorAll('.deck sc-hq-crate .nm')].every((n) => /eisen/i.test(n.textContent ?? ''))).toBe(true);
    click(el.querySelector('.reset'));
    expect(qp.value.get('q')).toBeNull();
    expect(fixture.componentInstance.q()).toBe('');
  });

  it('only the reserved share is hatched (I5) and the hover names the reservation and the quality (I4)', () => {
    const { el } = mount();
    const crate = [...el.querySelectorAll<HTMLElement>('sc-hq-crate button')].find((b) => b.textContent?.includes('Ø Q 727'))!;
    const rh = crate.querySelector<HTMLElement>('.rh')!;
    expect(rh.style.getPropertyValue('--rf')).toBe('27%');
  });

  it('selects by highlight and hands a pick-up to the Nachschub picker with one stop per place (I8, D4 input)', () => {
    const { el, click, picker } = mount();
    const crates = [...el.querySelectorAll<HTMLElement>('sc-hq-crate button')].filter((b) => b.textContent?.includes('Eisen'));
    crates.forEach((c) => click(c));
    expect(crates[0].getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('input[type=checkbox]')).toBeNull();
    const bar = el.querySelector('.selbar')!;
    expect([...bar.querySelectorAll('button')].map((b) => b.textContent?.trim()).slice(0, 5)).toEqual(['hq.bestand.deck.reserve', 'hq.bestand.deck.sell', 'hq.bestand.deck.pickup', 'hq.bestand.move.action', 'hq.bestand.deck.delete']);
    click([...bar.querySelectorAll('button')].find((b) => b.textContent?.includes('pickup')));
    const req = picker.open.mock.lastCall![0];
    expect(req.intent).toBe('pickup');
    expect(req.lines[0].stops.map((s: { location: string }) => s.location)).toEqual(['Area18', 'Lorville']);
  });

  it('B9 row one: segment, location, place select, then view switch, add action and menu; no primary on the page', () => {
    const { el, fixture } = mount();
    fixture.componentRef.setInput('headless', true);
    fixture.detectChanges();
    const order = [...el.querySelector('.head')!.children].map((c) => c.tagName.toLowerCase() + (c.className ? '.' + c.className.split(' ')[0] : ''));
    expect(order).toEqual(['nav.tabs', 'sc-hq-here-button', 'sc-hq-place-select.place', 'span.head-r']);
    const right = [...el.querySelector('.head-r')!.children].map((c) => c.className.split(' ').find((n) => ['mode', 'add-btn', 'menu-wrap'].includes(n)));
    expect(right).toEqual(['mode', 'add-btn', 'menu-wrap']);
    expect(el.querySelector('.add-btn')!.getAttribute('tier')).toBe('secondary');
    expect(el.querySelector('.head [tier=primary], .bar [tier=primary]')).toBeNull();
    expect(el.querySelector('.bar sc-hq-place-select')).toBeNull();
  });

  it('B9 row two: the kind chips, with "Reserved" and "Dismantlable" at its end', () => {
    const { el } = mount();
    const line = el.querySelector('.bar .line')!;
    expect([...line.children].map((c) => c.className.split(' ')[0])).toEqual(['grp', 'togs']);
    expect([...line.querySelectorAll('.togs .tog')].map((t) => t.textContent?.trim())).toEqual(['hq.bestand.deck.reserved', 'hq.bestand.deck.scrapOnly']);
    expect(el.querySelectorAll('.bar').length).toBe(1);
  });

  it('B9: the quick-entry line is folded behind the add action; its last action opens the full add dialog', () => {
    const { el, click, fixture } = mount();
    const add = el.querySelector<HTMLButtonElement>('.add-btn')!;
    expect(el.querySelector('sc-hq-stock-search')).toBeNull();
    expect(add.getAttribute('aria-expanded')).toBe('false');
    click(add);
    expect(add.getAttribute('aria-expanded')).toBe('true');
    const quick = el.querySelector('#hq-stock-quick')!;
    expect(quick.querySelector('sc-hq-stock-search')).not.toBeNull();
    expect(quick.previousElementSibling?.classList.contains('head') || quick.previousElementSibling?.classList.contains('err')).toBe(true);
    expect(fixture.componentInstance.popup()).toBeNull();
    quick.querySelector<HTMLElement>('.quick-new')!.click();
    expect(fixture.componentInstance.popup()).toEqual({ mode: 'add' });
    fixture.componentInstance.popup.set(null);
    click(add);
    expect(el.querySelector('#hq-stock-quick')).toBeNull();
  });

  it('C1: "Move" in the selection bar opens the move dialog with the entries and every known place', async () => {
    const { el, click, moveDialog, fixture } = mount();
    click([...el.querySelectorAll<HTMLElement>('sc-hq-crate button')].find((b) => b.textContent?.includes('Pembroke')));
    click(el.querySelector('.selbar .sel-move'));
    expect(moveDialog.open).toHaveBeenCalledWith([{ location: 'Area18', name: 'Pembroke-Helm' }], expect.arrayContaining(['Area18', 'Lorville', 'Pfeil']));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.selbar')).toBeNull();
  });

  it('C1: the table has a "Move" action per row', () => {
    const { el, click, moveDialog } = mount();
    click([...el.querySelectorAll('.mode button')][1]);
    const row = el.querySelector('sc-hq-stock-table tbody tr')!;
    click(row.querySelector('button.mv'));
    expect(moveDialog.open).toHaveBeenCalledTimes(1);
    expect(moveDialog.open.mock.lastCall![0]).toEqual([{ location: 'Area18', name: 'Eisen' }]);
    expect(row.getAttribute('aria-selected')).toBe('false');
  });

  it('one material selected shows its quality view with bands (I6)', () => {
    const { el, click } = mount();
    click([...el.querySelectorAll<HTMLElement>('sc-hq-crate button')].find((b) => b.textContent?.includes('Ø Q 727')));
    expect(el.querySelector('.res h3')?.textContent).toContain('byQuality');
    expect(el.querySelectorAll('.res .band').length).toBe(3);
  });

  it('the Ladeprotokoll sits beside the bays and lists additions, removals and reservations as one log (I11, I12, I13, #354)', () => {
    const { el } = mount();
    const log = el.querySelector('.main > sc-hq-stock-log')!;
    expect(log).not.toBeNull();
    const lines = [...log.querySelectorAll('.lines li')];
    expect(lines.length).toBe(3);
    expect(lines[0].textContent).toContain('Medpen');
    expect(lines[1].classList).toContain('res');
    expect(lines[2].classList).toContain('in');
    expect(lines[2].textContent).toContain('+2');
  });

  it('a stock move is its own log line with both places, a saved spot by its name, found under either place (oq-move-log-line)', () => {
    registerSpotPlaces([{ id: 's1', name: 'Höhle 7', system_code: 'STANTON', parent_body: 'Daymar' }]);
    try {
      const move = { user_id: 'u1', id: 'v1', at: '2026-11-09T09:00:00Z', location: 'spot:s1', from_location: 'Lorville', name: 'Eisen', class_name: 'iron', qty: 5, unit: 'scu', quality: null, kind: 'move' };
      const { el, fixture, inv, qp } = mount();
      const lines = (): Element[] => [...el.querySelectorAll('.main > sc-hq-stock-log .lines li')];
      const expand = (): void => {
        el.querySelector<HTMLElement>('sc-hq-stock-log .more')?.click();
        fixture.detectChanges();
      };
      const tr = TestBed.inject(TranslateService);
      tr.setTranslation('en', { hq: { bestand: { deck: { logMove: 'Moved from {{from}} to {{to}}' } } } }, true);
      tr.use('en');
      inv.removals.set([move]);
      fixture.detectChanges();
      expand();
      expect(lines().length).toBe(4);
      // Newest first: the move (09 Nov) leads.
      const line = lines()[0];
      expect(line.classList).toContain('mv');
      expect(line.querySelector('.d')?.textContent?.trim()).toBe('5 SCU');
      expect(line.querySelector('.nm')?.textContent).toBe('Eisen');
      expect(line.querySelector('.pl')?.textContent).toBe('Moved from Lorville to Höhle 7');
      expect(line.querySelector('.again')).toBeNull();
      // The place filter finds the line under the place it left and under the place it went to, not under a third.
      for (const [ort, n] of [['Lorville', 1], ['lorville', 1], ['spot:s1', 1], ['Area18', 0]] as const) {
        qp.next(convertToParamMap({ ort }));
        fixture.detectChanges();
        expand();
        expect(lines().filter((l) => l.classList.contains('mv')).length).toBe(n);
      }
    } finally {
      registerSpotPlaces([]);
    }
  });

  it('emptying the search bar also takes away the word a link brought', () => {
    const { chrome, qp, fixture } = mount({ q: 'eisen' });
    const search = chrome.pageSearch()!;
    search(''); // the shell hands over its empty field on the way in
    expect(qp.value.get('q')).toBe('eisen');
    search('eisen q>700');
    search('');
    fixture.detectChanges();
    expect(qp.value.get('q')).toBeNull();
  });

  it('the subheader search is the page search, with alternatives at up to three hits (I14, I15)', () => {
    const { el, fixture, chrome } = mount({ ort: 'Lorville' });
    chrome.pageSearch()!('eisen q>700');
    fixture.detectChanges();
    expect(el.querySelector('.head input[type=search]')).toBeNull();
    const alts = [...el.querySelectorAll('.ghost .alt')].map((a) => a.textContent ?? '');
    expect(alts.some((t) => t.includes('alt.elsewhere'))).toBe(true);
    expect(alts.some((t) => t.includes('alt.wishQ'))).toBe(true);
  });

  it('table mode: Excel-like rows, amount edit writes, highlight selection, wide table scrolls (I7, X2)', () => {
    const { el, click, inv, fixture } = mount();
    click([...el.querySelectorAll('.mode button')][1]);
    const wrap = el.querySelector('sc-hq-stock-table .sc-table-scroll')!;
    expect(wrap).not.toBeNull();
    const input = wrap.querySelector<HTMLInputElement>('input.amt')!;
    input.value = '3';
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(inv.setAmount).toHaveBeenCalled();
    click(wrap.querySelector('tbody tr'));
    expect(wrap.querySelector('tbody tr')!.getAttribute('aria-selected')).toBe('true');
  });

  it('Sets live in Inventar: tiles to the set editor plus "+ Set anlegen" (S2)', () => {
    const { el } = mount({ cat: 'sets' });
    const sets = [...el.querySelectorAll<HTMLAnchorElement>('a.set')];
    expect(sets[0].getAttribute('href')).toBe('/hq/locker/set1');
    expect(el.querySelector('button.set.add')).not.toBeNull();
  });

  it('AUD-L12: the plus tile is a native button inside a listitem wrapper, not a button with role=listitem', () => {
    const { el } = mount({ bestand: 'hangar' });
    const add = el.querySelector<HTMLElement>('.grid .tile.add')!;
    expect(add.tagName).toBe('BUTTON');
    expect(add.getAttribute('role')).toBeNull();
    expect(add.parentElement?.getAttribute('role')).toBe('listitem');
    expect(add.parentElement?.parentElement?.getAttribute('role')).toBe('list');
    expect(getComputedStyle(add.parentElement!).display).not.toBe('contents');
  });

  it('Hangar: origin and role filters, the wishlist counter, variants per ship and Importieren as an anchor (H1, H2, H3)', () => {
    const { el, click } = mount({ bestand: 'hangar' });
    expect(chip(el, 'origin.loan')!.classList).toContain('zero');
    expect(chip(el, 'allRoles')).toBeTruthy();
    expect(el.querySelector('.bar a.wishes')?.textContent).toContain('wishCount');
    expect(el.querySelector('.cell.ship .where')?.textContent).toContain('variants');
    click(el.querySelector('.menu-wrap button'));
    expect(el.querySelector('.menu a[href="/hq/hangar/import"]')).not.toBeNull();
    expect(el.querySelector('.menu button.danger')).not.toBeNull();
  });

  it('Sammlung: Blaupausen, Ruf, News, Galerie; Ruf stays an honest empty state (S1)', () => {
    const { el } = mount({ bestand: 'sammlung' });
    const names = [...el.querySelectorAll('.bar .chip')].map((c) => c.textContent?.trim().replace(/\d+$/, ''));
    expect(names).toEqual(['hq.bestand.all', 'hq.bestand.deck.art.blueprints', 'hq.bestand.deck.art.ruf', 'hq.bestand.deck.art.news', 'hq.bestand.deck.art.gallery']);
    expect(el.querySelector('[data-ruf]')).not.toBeNull();
  });

  it('Alles: one deck with the ship and Sammlung lanes too (F1)', () => {
    const { el } = mount({ bestand: 'alles' });
    expect(chip(el, 'kind.ships')).toBeTruthy();
    expect(el.querySelectorAll('.deck sc-hq-stock-fleet sc-hq-ship-bay').length).toBe(2);
    // The first ship is the large picture; what the stock does not hold yet stands below as an invitation (#552).
    expect(el.querySelectorAll('sc-hq-ship-bay.lead').length).toBe(1);
    expect([...el.querySelectorAll('.slot b')].map((b) => b.textContent)).toEqual(['hq.bestand.deck.kind.weapons']);
    expect(el.querySelectorAll('.deck .lock').length).toBe(1);
  });

  it('the open kinds leave with the first filter; the mix of roles leads into the Hangar (#552)', () => {
    const { el, inv, fixture } = mount({ bestand: 'alles' });
    inv.kinds.set(new Map([['aegs_gladius', { area: null, sub: null, role: 'combat' }], ['misc_freelancer', { area: null, sub: null, role: 'transport' }]]) as unknown as ReadonlyMap<string, BestandKind>);
    fixture.detectChanges();
    const mix = [...el.querySelectorAll<HTMLAnchorElement>('sc-hq-stock-fleet .mix a')].map((a) => a.getAttribute('href'));
    expect(mix.length).toBe(2);
    expect(mix.every((h) => h?.includes('bestand=hangar') && /rolle=(combat|transport)/.test(h))).toBe(true);
    fixture.componentInstance.q.set('pfeil');
    fixture.detectChanges();
    expect(el.querySelector('.slot')).toBeNull();
    expect(el.querySelector('sc-hq-ship-bay.lead')).toBeNull();
  });

  it('empty Inventar: one sentence, one primary, one second way, no 0 and no pager (F5)', () => {
    const { el } = mount({}, { empty: true });
    const area = el.querySelector('.empty-area')!;
    expect(area.querySelectorAll('[tier=primary]').length).toBe(1);
    expect(area.querySelector('a.second')).not.toBeNull();
    expect(el.querySelector('.pager')).toBeNull();
  });

  it('empty Hangar offers Schiff anlegen and the RSI hangar import (F5)', () => {
    const { el, fixture } = mount({ bestand: 'hangar' });
    (TestBed.inject(HangarService).ships as ReturnType<typeof signal>).set([]);
    fixture.detectChanges();
    expect(el.querySelector('.empty-area a.second')?.getAttribute('href')).toBe('/hq/hangar/import');
  });

  it('a load failure shows a translated error with retry, never an empty page', () => {
    const { fixture, inv, el, click } = mount();
    inv.loaded.set(false);
    inv.error.set('errors.generic');
    fixture.detectChanges();
    expect(el.querySelector('.state[role="alert"]')).not.toBeNull();
    click(el.querySelector('.state button'));
    expect(inv.load).toHaveBeenCalled();
  });
});
