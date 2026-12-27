import { ItemPathService } from '../../hq/data/item-path.service';
import { fakeItemPath } from '../../shared/item-path/item-path.testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, type Routes, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { NachschubService } from '../nachschub/nachschub.service';
import { AuthService } from '../../auth/auth.service';
import { HangarService } from '../../hangar/hangar.service';
import { fakeSupabase } from '../../testing/fake-supabase';
import { EINSATZ_CACHE_KEY, HqEinsatzService as EinsatzServiceToken } from '../data/hq-einsatz.service';
import { HqOwnershipService } from '../hq-ownership.service';
import { SUPPLIES_CACHE_KEY, SUPPLIES_STORAGE_KEY, HqSuppliesService } from '../hq-supplies.service';
import { HqPageNavService } from '../hq-page-nav.service';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { HqPlanComponent } from './hq-plan.component';

describe('HqPlanComponent', () => {
  const clean = () => {
    for (const k of [SUPPLIES_STORAGE_KEY, SUPPLIES_CACHE_KEY, EINSATZ_CACHE_KEY]) localStorage.removeItem(k);
  };
  beforeEach(clean);
  afterEach(clean);

  function make(withSupplies = true, routes: Routes = []) {
    TestBed.resetTestingModule();
    const fake = fakeSupabase();
    TestBed.configureTestingModule({
      providers: [ { provide: ItemPathService, useValue: fakeItemPath() },
        provideRouter(routes),
        provideTranslateService(),
        fake.provider,
        { provide: AuthService, useValue: { user: signal(null) } },
        { provide: HangarService, useValue: { ships: signal([]), roleLoadouts: signal([]) } },
        { provide: HqOwnershipService, useValue: { configs: signal([]), ensureLoaded: () => Promise.resolve() } },
      ],
    });
    const supplies = TestBed.inject(HqSuppliesService);
    if (withSupplies) {
      supplies.add('S3 Repeater', 2);
      supplies.add('Core', 1);
    }
    const f = TestBed.createComponent(HqPlanComponent);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  }

  const click = (f: { detectChanges(): void }, el: Element | null) => {
    (el as HTMLElement).click();
    f.detectChanges();
  };

  it('opens on the seven Nachschub slots: free slots are a plus that starts the flow, no separate button', () => {
    const { f, el } = make(false);
    expect(el.querySelector('sc-hq-nachschub-board')).not.toBeNull();
    expect(el.querySelectorAll('.board .slot').length).toBe(7);
    expect(el.querySelectorAll('.board .slot.free').length).toBe(1);
    expect(el.querySelectorAll('.board .slot.ghost').length).toBe(6);
    // "No operation yet" is an answer: it waits until the list was read.
    expect(el.querySelector('.intro')).toBeNull();
    f.componentInstance['ns'].loaded.set(true);
    f.detectChanges();
    expect(el.querySelector('.intro')).not.toBeNull();
    expect(el.querySelector('.classic')).toBeNull();
    click(f, el.querySelector('.board .slot.free .hit'));
    expect(el.querySelector('sc-hq-nachschub-flow')).not.toBeNull();
  });

  describe('"In einen Nachschub" from the cart', () => {
    const nach = (i: number) => ({ id: `n${i}`, name: `N${i}`, status: 'active' as const, slot: i, snapshot: {}, createdAt: '2026-11-07T10:00:00Z', archivedAt: null });
    const pick = async (active: number) => {
      localStorage.removeItem('sc.hq.nachschub.focus');
      const { f, el } = make(false, [{ path: '**', children: [] }]);
      const ns = f.componentInstance['ns'];
      ns.packages.set(Array.from({ length: active }, (_, i) => nach(i + 1)));
      ns.loaded.set(true);
      await TestBed.inject(Router).navigateByUrl('/hq?pick=' + encodeURIComponent('item:medpen~2'));
      f.detectChanges();
      await f.whenStable();
      f.detectChanges();
      return el;
    };

    it('opens a new Nachschub while a slot is free, straight on its Einsätze (the selection is made already)', async () => {
      const el = await pick(3);
      expect(el.querySelector('sc-hq-nachschub-flow .scp-title')?.textContent).toContain('hq.flow.titleNew');
      expect(el.querySelector('sc-hq-nachschub-flow .steps li.on b')?.textContent).toBe('2');
    });

    it('with all 7 slots taken it adds to an existing Nachschub instead of a doomed "new" flow', async () => {
      const el = await pick(7);
      const title = el.querySelector('sc-hq-nachschub-flow .scp-title');
      expect(title?.textContent).toContain('hq.flow.titleEdit');
      expect(el.querySelector('sc-hq-nachschub-flow .scp-st')?.textContent?.trim()).toBe('');
    });
  });

  describe('"Propose Einsätze" from HQ Start (?propose=<operation id>)', () => {
    const nach = (i: number) => ({ id: `n${i}`, name: `N${i}`, status: 'active' as const, slot: i, snapshot: {}, createdAt: '2026-11-07T10:00:00Z', archivedAt: null });
    const open = async (id: string) => {
      localStorage.removeItem('sc.hq.nachschub.focus');
      const { f, el } = make(false, [{ path: '**', children: [] }]);
      const ns = f.componentInstance['ns'];
      ns.packages.set([nach(1), nach(2)]);
      ns.loaded.set(true);
      await TestBed.inject(Router).navigateByUrl('/hq/plan?propose=' + id);
      f.detectChanges();
      await f.whenStable();
      f.detectChanges();
      return { f, el };
    };

    it('shows that Operation and opens its flow on the Einsätze step; the param is spent', async () => {
      const { f, el } = await open('n2');
      expect(f.componentInstance['focus'].selected()?.id).toBe('n2');
      expect(el.querySelector('sc-hq-nachschub-flow .scp-title')?.textContent).toContain('hq.flow.titleEdit');
      expect(el.querySelector('sc-hq-nachschub-flow .steps li.on b')?.textContent).toBe('2');
      expect(TestBed.inject(Router).url).not.toContain('propose');
    });

    it('an Operation that no longer exists opens nothing', async () => {
      const { el } = await open('gone');
      expect(el.querySelector('sc-hq-nachschub-flow')).toBeNull();
    });
  });

  it('AUD-L01: /hq?pick=… already on the route at creation does not throw and opens the flow once the list is loaded', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ItemPathService, useValue: fakeItemPath() },
        provideRouter([]),
        provideTranslateService(),
        fakeSupabase().provider,
        { provide: AuthService, useValue: { user: signal(null) } },
        { provide: HangarService, useValue: { ships: signal([]), roleLoadouts: signal([]) } },
        { provide: HqOwnershipService, useValue: { configs: signal([]), ensureLoaded: () => Promise.resolve() } },
        // the query map emits synchronously on subscribe, i.e. while the component's fields initialise
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ pick: 'item:medpen~2' })) } },
      ],
    });
    let f!: ReturnType<typeof TestBed.createComponent<HqPlanComponent>>;
    expect(() => {
      f = TestBed.createComponent(HqPlanComponent);
      f.detectChanges();
    }).not.toThrow();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('sc-hq-nachschub-flow')).toBeNull(); // still waiting for the list
    f.componentInstance['ns'].loaded.set(true);
    TestBed.flushEffects();
    f.detectChanges();
    expect(el.querySelector('sc-hq-nachschub-flow')).not.toBeNull();
    expect(f.componentInstance['flowPicks']()).toEqual([{ key: 'item:medpen', qty: 2 }]);
  });

  it('AUD-L14: after a delete focus lands on the main button of the Nachschub that moved up, never on a trash button', async () => {
    const { f, el } = make(false);
    const c = f.componentInstance as unknown as { ns: { packages: { set(v: unknown[]): void }; loaded: { set(v: boolean): void }; remove: unknown }; askRemove(id: string, k: 'remove'): void; doRemove(back: boolean): Promise<void> };
    const nach = (i: number) => ({ id: `n${i}`, name: `N${i}`, status: 'active' as const, slot: i, snapshot: {}, createdAt: `2026-11-0${i}T10:00:00Z`, archivedAt: null });
    c.ns.packages.set([nach(1), nach(2), nach(3)]);
    c.ns.loaded.set(true);
    f.detectChanges();
    const dels = () => [...el.querySelectorAll<HTMLElement>('.board .slot .del')];
    expect(dels().length).toBe(3);
    dels()[0].focus();
    c.askRemove('n1', 'remove');
    f.detectChanges();
    // The Nachschub is gone; the slots are keyed by position, so the next one's trash button now sits under the focus.
    c.ns.remove = () => {
      c.ns.packages.set([nach(2), nach(3)]);
      return Promise.resolve({ ok: true, key: 'x' });
    };
    await c.doRemove(false);
    f.detectChanges();
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const active = document.activeElement as HTMLElement;
    expect(active.closest('.del')).toBeNull();
    expect(active.classList).toContain('hit');
    expect(active.closest('.slot')?.textContent).toContain('N2');
  });

  it('the archive opens from the end of the board', () => {
    const { f, el } = make(false);
    click(f, el.querySelector('.board .archive'));
    expect(el.querySelector('sc-hq-nachschub-archive-dialog')).not.toBeNull();
  });

  it('an event Operation that cannot come back from the archive says why', async () => {
    const { f, el } = make(false);
    const cmp = f.componentInstance as unknown as { ns: NachschubService; events: { resume(id: string): Promise<boolean> }; reactivate(id: string): Promise<void> };
    const n = { id: 'ev1', name: 'Ev', status: 'archived' as const, slot: null, snapshot: {}, createdAt: '2026-11-07T10:00:00Z', archivedAt: '2026-11-08T10:00:00Z', type: 'event' as const, eventId: 'e' };
    cmp.ns.packages.set([n, ...Array.from({ length: 7 }, (_, i) => ({ ...n, id: `a${i}`, status: 'active' as const, slot: i + 1, archivedAt: null }))]);
    vi.spyOn(cmp.events, 'resume').mockResolvedValue(false);
    await cmp.reactivate('ev1');
    f.detectChanges();
    expect(el.querySelector('.notice')?.textContent).toContain('hq.nachschub.slotsFull');
  });

  it('H3: deleting an archived Operation asks first (danger) and only then deletes; "no" deletes nothing', async () => {
    const { f } = make(false);
    const ns = f.componentInstance['ns'];
    const confirm = vi.spyOn(TestBed.inject(ScConfirmService), 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const del = vi.spyOn(ns, 'removeArchived').mockResolvedValue({ ok: true, key: 'hq.nachschub.done.removed', undo: async () => ({ ok: true, key: 'hq.nachschub.done.undone' }) });
    await f.componentInstance['removeArchived']('old');
    expect(del).not.toHaveBeenCalled();
    await f.componentInstance['removeArchived']('old');
    expect(confirm.mock.calls[1][0]).toEqual(expect.objectContaining({ tone: 'danger', messageKey: 'hq.archive.removeMsg' }));
    expect(del).toHaveBeenCalledWith('old');
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('.notice button')).not.toBeNull(); // the undo toast
  });

  it('W5.2: the classic Auswahl / Route face, the opt-in, Blueprint progress, commodity prices and shared Einsaetze are gone from Planen', () => {
    const { el } = make();
    expect(el.querySelector('.classic')).toBeNull();
    expect(el.querySelector('.switch')).toBeNull();
    for (const tag of ['sc-hq-community-optin', 'sc-hq-blueprint-progress', 'sc-hq-commodity-prices', 'sc-hq-shared-einsaetze', 'sc-hq-plan-map', 'sc-hq-mood-toggles']) {
      expect(el.querySelector(tag), tag).toBeNull();
    }
  });

  it('an Einsatz that belongs to a Nachschub selects that Nachschub when it is opened from elsewhere', () => {
    const { f } = make();
    const row = { id: 'e1', title: 'Bounty v3', status: 'planned', steps: [], deletedAt: null, packageId: 'pkg-1' };
    (TestBed.inject(EinsatzServiceToken) as unknown as { rows: { set(v: unknown[]): void } }).rows.set([row]);
    const select = vi.spyOn(f.componentInstance['focus'], 'select').mockReturnValue(undefined as never);
    TestBed.inject(HqPageNavService).routeFocus.set({ id: row.id });
    f.detectChanges();
    expect(select).toHaveBeenCalledWith('pkg-1');
  });
});
