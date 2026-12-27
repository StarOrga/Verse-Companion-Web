import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AccountPrefsService } from '../../core/account-prefs.service';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqHereService } from './hq-here.service';
import { HqLocationCoordsService } from './hq-location-coords';
import { HqStockSearchComponent } from './hq-stock-search.component';

describe('HqStockSearchComponent', () => {
  function mount() {
    const inv = {
      items: signal([{ location: 'Area18', name: 'Medpen', class_name: 'item:medpen', qty: 2, unit: 'pcs' }]),
      addStock: vi.fn().mockResolvedValue(true),
      takeOut: vi.fn().mockResolvedValue(true),
      removeStock: vi.fn().mockResolvedValue(true),
      undoTakeOut: vi.fn().mockResolvedValue(true),
      error: signal<string | null>(null),
    };
    const offer = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: HqInventoryService, useValue: inv },
        { provide: HqHereService, useValue: { current: signal(null) } },
        { provide: HqLocationCoordsService, useValue: { ensureLoaded: () => undefined, coords: signal(null) } },
        { provide: AccountPrefsService, useValue: { prefs: signal(null), set: () => undefined } },
        { provide: UndoToastService, useValue: { offer } },
      ],
    });
    const f = TestBed.createComponent(HqStockSearchComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const field = (name: 'item' | 'ort') => el.querySelector<HTMLInputElement>(`.f.${name} input`)!;
    const type = (name: 'item' | 'ort', v: string) => {
      field(name).value = v;
      field(name).dispatchEvent(new Event('input'));
      f.detectChanges();
    };
    const press = (name: 'item' | 'ort', key: string) => {
      field(name).dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
      f.detectChanges();
    };
    const book = async (i: number) => {
      el.querySelectorAll<HTMLButtonElement>('.acts button')[i].click();
      await f.whenStable();
    };
    return { f, el, inv, offer, field, type, press, book };
  }

  it('the undo of a take-out brings the entry back with its class, so it still counts for wishes', async () => {
    const { inv, offer, type, book } = mount();
    type('item', 'Medpen');
    type('ort', 'Area18');
    inv.takeOut.mockImplementation(async () => {
      inv.items.set([]);
      return true;
    });
    await book(1);
    offer.mock.lastCall![0].onUndo();
    expect(inv.undoTakeOut).toHaveBeenCalledWith(expect.objectContaining({ location: 'Area18', name: 'Medpen', class_name: 'item:medpen', qty: 2 }), 1);
  });

  it('an undo that fails says so', async () => {
    const { f, el, inv, offer, type, book } = mount();
    type('item', 'Medpen');
    type('ort', 'Area18');
    await book(1);
    inv.undoTakeOut.mockResolvedValue(false);
    inv.error.set('errors.timeout');
    offer.mock.lastCall![0].onUndo();
    await f.whenStable();
    f.detectChanges();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('errors.timeout');
  });

  it('putting a known item to a new place keeps its class', async () => {
    const { inv, type, book } = mount();
    type('item', 'Medpen');
    type('ort', 'Lorville');
    await book(0);
    expect(inv.addStock).toHaveBeenCalledWith('Lorville', 'Medpen', 1, 'pcs', 'item:medpen');
  });

  it('tabbing past an empty field fills in nothing; typed text still takes the first suggestion', () => {
    const { field, type, press } = mount();
    field('ort').dispatchEvent(new Event('focus'));
    press('ort', 'Tab');
    expect(field('ort').value).toBe('');
    type('ort', 'Lorv');
    press('ort', 'Tab');
    expect(field('ort').value).toBe('Lorville');
  });

  it('names the suggestion the arrows stand on to a screen reader', () => {
    const { el, field, type, press } = mount();
    type('item', 'Med');
    press('item', 'ArrowDown');
    const id = field('item').getAttribute('aria-activedescendant');
    expect(id).toBeTruthy();
    expect(el.querySelector(`#${id}`)?.textContent).toBe('Medpen');
  });
});
