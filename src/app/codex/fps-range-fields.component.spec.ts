import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { FpsRangeFieldsComponent, FpsRangeTextChange, rangeTextOf, withRangeText } from './fps-range-fields.component';
import { FPS_RANGE_DEFS } from './fps-value-ranges';

describe('FpsRangeFieldsComponent (shared FPS value range fields)', () => {
  async function mount(texts: Record<string, string> = {}, defs = FPS_RANGE_DEFS.weapon) {
    await TestBed.configureTestingModule({
      imports: [FpsRangeFieldsComponent],
      providers: [provideTranslateService({ fallbackLang: 'en' })],
    }).compileComponents();
    const fixture = TestBed.createComponent(FpsRangeFieldsComponent);
    fixture.componentRef.setInput('defs', defs);
    fixture.componentRef.setInput('texts', texts);
    const changes: FpsRangeTextChange[] = [];
    fixture.componentInstance.textChange.subscribe((c) => changes.push(c));
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, changes };
  }

  it('renders one facet per def with a min and a max field', async () => {
    const { el } = await mount();
    const facets = Array.from(el.querySelectorAll('.facet.range'));
    expect(facets.map((f) => f.getAttribute('data-range'))).toEqual(['dmg', 'dps', 'rof']);
    expect(facets[0].querySelectorAll('input.range-input').length).toBe(2);
    // The label names the group for assistive tech.
    const group = facets[0].querySelector('.range-fields')!;
    expect(el.querySelector('#' + group.getAttribute('aria-labelledby'))).not.toBeNull();
  });

  it('emits each typed bound', async () => {
    const { el, changes } = await mount();
    const max = el.querySelector<HTMLInputElement>('[data-range="dps"] input[data-bound="max"]')!;
    max.value = '120';
    max.dispatchEvent(new Event('input'));
    expect(changes).toEqual([{ key: 'dps', bound: 'max', text: '120' }]);
  });

  it('marks an inverted pair (min > max) with the warning frame', async () => {
    const { el } = await mount({ 'dmg.min': '50', 'dmg.max': '10' });
    expect(el.querySelector('[data-range="dmg"] .range-fields')!.classList).toContain('bad');
    expect(el.querySelector('[data-range="dps"] .range-fields')!.classList).not.toContain('bad');
  });

  it('shows the clear button only with text, and clearing empties both bounds', async () => {
    const { el, changes } = await mount({ 'rof.min': '300' });
    expect(el.querySelector('[data-range="dmg"] .range-clear')).toBeNull();
    (el.querySelector('[data-range="rof"] .range-clear') as HTMLButtonElement).click();
    expect(changes).toEqual([
      { key: 'rof', bound: 'min', text: '' },
      { key: 'rof', bound: 'max', text: '' },
    ]);
  });

  it('gives two instances distinct label ids', async () => {
    const { el } = await mount();
    const second = TestBed.createComponent(FpsRangeFieldsComponent);
    second.componentRef.setInput('defs', FPS_RANGE_DEFS.weapon);
    second.detectChanges();
    const a = el.querySelector('.range-label')!.id;
    const b = (second.nativeElement as HTMLElement).querySelector('.range-label')!.id;
    expect(a).not.toBe(b);
  });

  it('withRangeText sets and drops one bound', () => {
    const t = withRangeText({}, { key: 'mass', bound: 'max', text: '6' });
    expect(rangeTextOf(t, 'mass', 'max')).toBe('6');
    expect(withRangeText(t, { key: 'mass', bound: 'max', text: '' })).toEqual({});
  });
});
