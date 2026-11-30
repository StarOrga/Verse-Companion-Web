import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { FriendsService } from '../../social/friends.service';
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
      items: signal([{ location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 15, unit: 'scu', stacks: [], reservations: [] }]),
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

  it('the selects are named by their visible label, not wrapped in one', () => {
    const { el } = mount();
    for (const sel of ['sc-select.friend', 'sc-select.quality']) {
      expect(el.querySelector(sel)!.closest('label')).toBeNull();
      expect(el.querySelector(`${sel} .trigger`)?.getAttribute('aria-label')).toBeTruthy();
    }
  });
});
