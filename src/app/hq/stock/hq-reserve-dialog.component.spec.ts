import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { FriendsService } from '../../social/friends.service';
import type { HqInventoryItemRow } from '../data/hq-db.types';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqReserveDialogComponent } from './hq-reserve-dialog.component';
import type { DeckCrate } from './hq-stock-deck';

describe('HqReserveDialogComponent (D2 / I8)', () => {
  const crate = {
    key: 'k', location: 'Area18', name: 'Eisen', className: 'iron', unit: 'scu', qty: 15, reserved: 0, available: 15,
    anyReservations: [], knownQty: 15, unknownQty: 0, avg: 800, min: 600, max: 900, kind: 'materials', sub: 'refined',
    stacks: [
      { quality: 900, qty: 9, reserved: 0, available: 9, reservations: [] },
      { quality: 600, qty: 6, reserved: 0, available: 6, reservations: [] },
    ],
  } as unknown as DeckCrate;

  function mount() {
    const inv = {
      items: signal([{ location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 15, unit: 'scu', stacks: [{ quality: 900, qty: 9 }, { quality: 600, qty: 6 }], reservations: [] }] as unknown as HqInventoryItemRow[]),
      error: signal<string | null>(null),
      reserve: vi.fn().mockName('reserve').mockResolvedValue(true),
    };
    const friends = {
      graph: signal({ friends: [{ user_id: 'f-1', display_name: 'Kaelis', username: 'kaelis' }, { user_id: 'f-2', display_name: 'Mira', username: 'mira' }], incoming: [], outgoing: [], blocked: [] }),
      load: vi.fn().mockName('load').mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      imports: [HqReserveDialogComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: HqInventoryService, useValue: inv },
        { provide: FriendsService, useValue: friends },
        { provide: ScConfirmService, useValue: { confirm: vi.fn().mockName('confirm') } },
      ],
    });
    const fixture = TestBed.createComponent(HqReserveDialogComponent);
    fixture.componentRef.setInput('crates', [crate]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    /** Opens the select with a real click on its trigger and picks the option with a real, bubbling click. */
    const pick = (select: string, text: string): void => {
      el.querySelector<HTMLElement>(`${select} .trigger`)!.click();
      fixture.detectChanges();
      [...el.querySelectorAll<HTMLElement>(`${select} [role=option]`)].find((o) => o.textContent?.includes(text))!.click();
      fixture.detectChanges();
    };
    return { fixture, el, inv, pick };
  }

  it('picking a friend closes the list and keeps the choice (the click must not reopen it)', () => {
    const { el, pick } = mount();
    pick('sc-select.friend', 'Mira');
    expect(el.querySelector('sc-select.friend [role=listbox]')).toBeNull();
    expect(el.querySelector('sc-select.friend .trigger')?.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('sc-select.friend .trigger')?.textContent).toContain('Mira');
  });

  it('picking a quality stack closes the list and sets the amount to that stack', async () => {
    const { el, fixture, pick } = mount();
    pick('sc-select.quality', 'Q 600');
    expect(el.querySelector('sc-select.quality [role=listbox]')).toBeNull();
    expect(el.querySelector('sc-select.quality .trigger')?.getAttribute('aria-expanded')).toBe('false');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('.amt input')?.value).toBe('6');
  });

  it('after a reservation the next one starts from what is still free', async () => {
    const { el, fixture, inv, pick } = mount();
    /** The field once ngModel has written the value into it (it does so one step late). */
    const amount = async (): Promise<string | undefined> => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      return el.querySelector<HTMLInputElement>('.amt input')?.value;
    };
    expect(await amount()).toBe('15');
    inv.reserve.mockImplementation(async () => {
      inv.items.update((l) => l.map((i) => ({ ...i, reservations: [{ id: 'r1', amount: 11, note: '', at: '2026-11-08T10:00:00Z', friendId: 'f-2', quality: null }] }) as unknown as HqInventoryItemRow));
      return true;
    });
    pick('sc-select.friend', 'Mira');
    await (fixture.componentInstance as unknown as { save(): Promise<void> }).save();
    expect(inv.reserve).toHaveBeenCalledTimes(1);
    expect(await amount()).toBe('4');
  });

  it('several containers, one fails: it says how many worked and the page is told that something changed', async () => {
    const { fixture, el, inv } = mount();
    const lead = { ...crate, key: 'k2', name: 'Blei' } as DeckCrate;
    inv.items.update((l) => [...l, { ...l[0], name: 'Blei' }]);
    fixture.componentRef.setInput('crates', [crate, lead]);
    inv.reserve.mockImplementation(async (ref: { name: string }) => {
      if (ref.name === 'Eisen') inv.error.set('errors.timeout');
      else inv.error.set(null);
      return ref.name !== 'Eisen';
    });
    const page = fixture.componentInstance;
    page['note'].set('Verkauf');
    await page['save']();
    fixture.detectChanges();
    const said = el.querySelector('.dlg-err')?.textContent;
    expect(said).toContain('errors.timeout');
    expect(said).toContain('hq.bestand.deck.rsv.partial');
    expect(page['partial']()).toEqual({ n: 1, total: 2 });
    expect(page['changed']()).toBe(true);
  });

  it('the selects are named by their visible label, not wrapped in one', () => {
    const { el } = mount();
    for (const sel of ['sc-select.friend', 'sc-select.quality']) {
      expect(el.querySelector(sel)!.closest('label')).toBeNull();
      expect(el.querySelector(`${sel} .trigger`)?.getAttribute('aria-label')).toBeTruthy();
    }
  });
});
