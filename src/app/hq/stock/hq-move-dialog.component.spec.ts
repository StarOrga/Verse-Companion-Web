import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqMoveDialogComponent, type MoveEntry } from './hq-move-dialog.component';
import { registerSpotPlaces } from './hq-spot-places';
import { type MoveRow, planMove } from './hq-stock-move';
import { HqStockMoveService, type MoveRequest } from './hq-stock-move.service';

describe('HqMoveDialogComponent (HQ redesign C1)', () => {
  const items: MoveRow[] = [
    { location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 15, unit: 'scu', stacks: [], reservations: [{ id: 'r1', amount: 4, note: 'Kaelis', at: '2026-11-08T10:00:00Z' }] },
    { location: 'Lorville', name: 'Eisen', class_name: 'iron', qty: 9, unit: 'scu', stacks: [], reservations: [] },
    { location: 'Area18', name: 'Medpen', class_name: 'medpen', qty: 2, unit: 'pcs', stacks: [], reservations: [] },
  ];

  function mount(entries: MoveEntry[], moveOk: boolean | ((r: MoveRequest) => boolean) = true) {
    const stock = signal<readonly MoveRow[]>(items);
    registerSpotPlaces([{ id: 's1', name: 'Höhle 7', system_code: 'STANTON', parent_body: 'Daymar' }]);
    const find = (l: string, n: string) => stock().find((i) => i.location === l && i.name === n);
    const mover = {
      error: signal<string | null>(null),
      // Like the service: an entry that is not in the stock (any more) blocks with "amount".
      plan: (r: MoveRequest) => {
        const row = find(r.location, r.name);
        return row ? planMove(row, find(r.to, r.name), r.to, r.amount) : { block: 'amount' as const };
      },
      move: vi.fn().mockName('move').mockImplementation((r: MoveRequest) => {
        const ok = typeof moveOk === 'function' ? moveOk(r) : moveOk;
        if (!ok) mover.error.set('errors.timeout');
        else stock.update((l) => l.filter((i) => i.location !== r.location || i.name !== r.name));
        return Promise.resolve(ok);
      }),
    };
    TestBed.configureTestingModule({
      imports: [HqMoveDialogComponent],
      providers: [provideRouter([]), provideTranslateService(), { provide: HqInventoryService, useValue: { items: stock } }, { provide: HqStockMoveService, useValue: mover }],
    });
    const fixture = TestBed.createComponent(HqMoveDialogComponent);
    fixture.componentRef.setInput('entries', entries);
    fixture.componentRef.setInput('places', ['Area18', 'Lorville', 'spot:s1']);
    const closed: boolean[] = [];
    fixture.componentInstance.closed.subscribe((v) => closed.push(v));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const pick = (text: string): void => {
      el.querySelector<HTMLElement>('sc-select.to .trigger')!.click();
      fixture.detectChanges();
      [...el.querySelectorAll<HTMLElement>('sc-select.to [role=option]')].find((o) => o.textContent?.includes(text))!.click();
      fixture.detectChanges();
    };
    const amount = (v: string): void => {
      const input = el.querySelector<HTMLInputElement>('input[name=move-amount]')!;
      input.value = v;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const go = () => el.querySelector<HTMLButtonElement>('button.go')!;
    return { fixture, el, mover, closed, pick, amount, go };
  }

  afterEach(() => registerSpotPlaces([]));

  it('is the confirmation: without a place "Move" is disabled and nothing is written', () => {
    const { el, mover, go } = mount([{ location: 'Area18', name: 'Eisen' }]);
    expect(go().disabled).toBe(true);
    go().click();
    expect(mover.move).not.toHaveBeenCalled();
    expect(el.querySelector('.from')?.textContent).toContain('hq.bestand.move.from');
  });

  it('lists the spot with its mark and leaves the own place out', () => {
    const { el, fixture } = mount([{ location: 'Area18', name: 'Eisen' }]);
    el.querySelector<HTMLElement>('sc-select.to .trigger')!.click();
    fixture.detectChanges();
    const opts = [...el.querySelectorAll('sc-select.to [role=option]')].map((o) => o.textContent?.trim() ?? '');
    expect(opts.some((o) => o.includes('hq.bestand.move.spotLabel'))).toBe(true);
    expect(opts.some((o) => o.startsWith('Lorville'))).toBe(true);
    expect(opts.some((o) => o.startsWith('Area18'))).toBe(false);
  });

  it('moves the whole entry to a saved spot in one step and says that the reservations move along', async () => {
    const { el, mover, closed, pick, go } = mount([{ location: 'Area18', name: 'Eisen' }]);
    pick('spotLabel');
    expect(el.querySelector('sc-select.to [role=listbox]')).toBeNull();
    expect(el.querySelector('.hint')?.textContent).toContain('hq.bestand.move.withReservations');
    expect(go().disabled).toBe(false);
    go().click();
    await Promise.resolve();
    await Promise.resolve();
    expect(mover.move).toHaveBeenCalledWith({ location: 'Area18', name: 'Eisen', to: 'spot:s1', amount: null });
    expect(closed).toEqual([true]);
  });

  it('names the merge when the target already holds the item, and blocks a part above the free amount', () => {
    const { el, pick, amount, go } = mount([{ location: 'Area18', name: 'Eisen' }]);
    pick('Lorville');
    expect([...el.querySelectorAll('.hint')].some((h) => h.textContent?.includes('hq.bestand.move.merge'))).toBe(true);
    amount('12');
    expect(el.querySelector('.dlg-err')?.textContent).toContain('hq.bestand.move.block.reserved');
    expect(go().disabled).toBe(true);
    amount('5');
    expect(el.querySelector('.dlg-err')).toBeNull();
    expect(go().disabled).toBe(false);
  });

  it('a failed move shows the translated error and keeps the dialog open', async () => {
    const { el, fixture, closed, pick, go } = mount([{ location: 'Area18', name: 'Eisen' }], false);
    pick('Lorville');
    go().click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(el.querySelector('.dlg-err[role=alert]')?.textContent).toContain('errors.timeout');
    expect(closed).toEqual([]);
  });

  it('one of several fails: it says how many moved, and "Move" tries only the rest', async () => {
    let up = false;
    const { el, fixture, mover, closed, pick, go } = mount([{ location: 'Area18', name: 'Eisen' }, { location: 'Area18', name: 'Medpen' }], (r) => up || r.name === 'Eisen');
    pick('Lorville');
    go().click();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    const said = [...el.querySelectorAll('.dlg-err')].map((e) => e.textContent).join(' ');
    expect(said).toContain('hq.bestand.move.partial');
    expect(said).not.toContain('hq.bestand.move.block');
    expect(go().disabled).toBe(false);
    up = true;
    mover.move.mockClear();
    go().click();
    await new Promise((r) => setTimeout(r));
    expect(mover.move.mock.calls.map((c) => (c[0] as MoveRequest).name)).toEqual(['Medpen']);
    expect(closed).toEqual([true]);
  });

  it('several entries move whole; the ones already at the target stay', async () => {
    const { el, mover, pick, go } = mount([{ location: 'Area18', name: 'Eisen' }, { location: 'Area18', name: 'Medpen' }, { location: 'Lorville', name: 'Eisen' }]);
    expect(el.querySelector('input[name=move-amount]')).toBeNull();
    pick('Lorville');
    expect([...el.querySelectorAll('.hint')].map((h) => h.textContent).join(' ')).toContain('hq.bestand.move.alreadyThere');
    go().click();
    await new Promise((r) => setTimeout(r));
    expect(mover.move.mock.calls.map((c) => (c[0] as MoveRequest).name + '@' + (c[0] as MoveRequest).location)).toEqual(['Eisen@Area18', 'Medpen@Area18']);
  });
});
