import { TestBed } from '@angular/core/testing';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { type LogLine, HqStockLogComponent } from './hq-stock-log.component';
import { isMoveLineUnknown, isMoveLogRow, moveLines } from './hq-stock-move-log';

describe('Load log: the move line (follow-up oq-move-log-line)', () => {
  const row = (over: Record<string, unknown>) =>
    ({ user_id: 'u1', id: 'x', at: '2026-11-30T10:00:00Z', location: 'Lorville', name: 'Eisen', class_name: 'iron', qty: 5, unit: 'scu', quality: null, kind: 'take', ...over }) as never;

  it('reads the move rows with their two places, newest first, and nothing else', () => {
    const lines = moveLines([
      row({ id: 'a', kind: 'add' }),
      row({ id: 'm-old', kind: 'move', from_location: 'Area18', at: '2026-11-29T10:00:00Z' }),
      row({ id: 'm-new', kind: 'move', from_location: 'spot:s1', location: 'Area18', qty: '1.5' }),
      row({ id: 'broken', kind: 'move', from_location: null }),
      row({ id: 't', kind: 'take' }),
    ]);
    expect(lines).toEqual([
      { key: 'v:m-new', at: '2026-11-30T10:00:00Z', from: 'spot:s1', to: 'Area18', name: 'Eisen', className: 'iron', qty: 1.5, unit: 'scu' },
      { key: 'v:m-old', at: '2026-11-29T10:00:00Z', from: 'Area18', to: 'Lorville', name: 'Eisen', className: 'iron', qty: 5, unit: 'scu' },
    ]);
    expect(isMoveLogRow({ kind: 'move' })).toBe(true);
    expect(isMoveLogRow({ kind: 'add' })).toBe(false);
  });

  it('knows the answers of a database without the migration, and only those', () => {
    for (const code of ['PGRST204', '42703']) expect(isMoveLineUnknown({ code })).toBe(true);
    // A check violation means "no migration" only when it is the kind check that knows no move.
    expect(isMoveLineUnknown({ code: '23514', message: 'new row for relation "hq_inventory_removals" violates check constraint "hq_inv_rem_kind"' })).toBe(true);
    expect(isMoveLineUnknown({ code: '23514', message: 'new row for relation "hq_inventory_removals" violates check constraint "hq_inv_rem_move"' })).toBe(false);
    expect(isMoveLineUnknown({ code: '23514' })).toBe(false);
    for (const err of [{ code: '57014' }, { code: '42501' }, {}, null, new Error('offline')]) expect(isMoveLineUnknown(err)).toBe(false);
  });

  function mount(lines: LogLine[], lang: 'de' | 'en') {
    TestBed.configureTestingModule({ imports: [HqStockLogComponent], providers: [provideTranslateService()] });
    const tr = TestBed.inject(TranslateService);
    tr.setTranslation(lang, lang === 'de' ? de : en);
    tr.use(lang);
    const fixture = TestBed.createComponent(HqStockLogComponent);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const LINES: LogLine[] = [
    { key: 'v:1', at: '2026-11-30T10:00:00Z', kind: 'move', name: 'Eisen', className: 'iron', qty: 5, unit: 'scu', place: 'Höhle 7', from: 'Area18' },
    { key: 'o:1', at: '2026-11-29T10:00:00Z', kind: 'out', name: 'Medpen', className: 'medpen', qty: 2, unit: 'pcs', place: 'Lorville' },
  ];

  it('renders a move as its own line: amount without a sign, "Moved from A to B", no reorder action', () => {
    const el = mount(LINES, 'en');
    const [move, out] = [...el.querySelectorAll('.lines li')];
    expect(move.classList.contains('mv')).toBe(true);
    expect(move.querySelector('.d')?.textContent?.trim()).toBe('5 SCU');
    expect(move.querySelector('.nm')?.textContent).toBe('Eisen');
    expect(move.querySelector('.pl')?.textContent).toBe('Moved from Area18 to Höhle 7');
    expect(move.querySelector('.again')).toBeNull();
    expect(out.querySelector('.pl')?.textContent).toBe('Lorville');
    expect(out.querySelector('.again')).not.toBeNull();
    expect(out.querySelector('.d')?.textContent?.trim()).toBe('−2×');
    // "Reorder" counts removals only.
    expect(el.querySelector('.foot [scAction]')?.textContent).toContain('(1)');
  });

  it('says it in German too', () => {
    const el = mount(LINES, 'de');
    expect(el.querySelector('.lines li.mv .pl')?.textContent).toBe('Verschoben von Area18 nach Höhle 7');
  });
});
