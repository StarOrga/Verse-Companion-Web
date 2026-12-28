import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexKpiBandComponent } from './codex-kpi-band.component';
import { KpiCell } from './codex-loadout-stats';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';

describe('CodexKpiBandComponent', () => {
  let fixture: ComponentFixture<CodexKpiBandComponent>;

  const cells: KpiCell[] = [
    { key: 'alpha', labelKey: 'codex.kpi.alpha', format: 'dec', value: 120, delta: null, accent: true, gapKey: null },
    { key: 'burstDps', labelKey: 'codex.kpi.burstDps', format: 'perSec', value: null, delta: null, accent: false, gapKey: 'codex.summary.gap.noFireRate' },
    { key: 'sustainedDps', labelKey: 'codex.kpi.sustainedDps', format: 'perSec', value: null, delta: null, accent: false, gapKey: 'codex.summary.gap.noFireRate' },
    { key: 'missiles', labelKey: 'codex.kpi.missiles', format: 'dec', value: null, delta: null, accent: false, gapKey: 'codex.summary.gap.noMissiles' },
    {
      key: 'shieldHp',
      labelKey: 'codex.kpi.shieldHp',
      format: 'int',
      value: 1200,
      delta: { direction: 'up', good: true, pctText: '+20%', raw: 200 },
      accent: false,
      gapKey: null,
    },
    { key: 'shieldRegen', labelKey: 'codex.kpi.shieldRegen', format: 'perSec', value: 60, delta: null, accent: false, gapKey: null },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CodexKpiBandComponent],
      providers: [provideTranslateService()],
    }).compileComponents();
    fixture = TestBed.createComponent(CodexKpiBandComponent);
    fixture.componentRef.setInput('cells', cells);
    fixture.detectChanges();
  });

  // #240: the inner grid used to be the sticky box, but its parent is the
  // host — exactly as tall as the band — so it never moved. The HOST sticks.
  // Above 720px (the 1280px test window) it must stick.
  it('sticks as a whole (the host), not via the inner grid', () => {
    const host: HTMLElement = fixture.nativeElement;
    if (window.innerWidth > 720) expect(getComputedStyle(host).position).toBe('sticky');
    expect(getComputedStyle(host.querySelector('.kpi-band')!).position).toBe('static');
  });

  it('renders exactly six cells', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.kpi-cell').length).toBe(6);
  });

  it('marks the mission lead metric as the accent cell', () => {
    const el: HTMLElement = fixture.nativeElement;
    const accents = el.querySelectorAll('.kpi-cell.accent');
    expect(accents.length).toBe(1);
    expect(accents[0].textContent).toContain('120');
  });

  it('renders a gap dash with a tooltip when the value is absent', () => {
    const el: HTMLElement = fixture.nativeElement;
    const gapCell = el.querySelectorAll('.kpi-cell.gap')[0];
    const dash = gapCell.querySelector('.gap-dash')!;
    expect(dash.textContent?.trim()).toBe('—');
    const dashDebugEl = fixture.debugElement.queryAll(By.css('.gap-dash')).find((de) => de.nativeElement === dash)!;
    expect(dashDebugEl.injector.get(ScTooltipDirective).scTooltip()).toBe('codex.summary.gap.noFireRate');
  });

  it('shows the delta chip only for cells that have one', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.kpi-delta').length).toBe(1);
    expect(el.querySelector('.kpi-delta.good')).toBeTruthy();
  });

  it('renders the delta chip as the forced-sign absolute change, with the percentage only as the tooltip', () => {
    const el: HTMLElement = fixture.nativeElement;
    const chip = el.querySelector('.kpi-delta')!;
    expect(chip.textContent?.trim()).toBe('+200');
    const chipDebugEl = fixture.debugElement.queryAll(By.css('.kpi-delta')).find((de) => de.nativeElement === chip)!;
    expect(chipDebugEl.injector.get(ScTooltipDirective).scTooltip()).toBe('+20%');
  });

  it('tints a worse delta in the warning colour, not danger (a comparison is not an error)', () => {
    fixture.componentRef.setInput('cells', [
      {
        ...cells[4],
        delta: { direction: 'down', good: false, pctText: '-10%', raw: -10 },
      },
    ]);
    fixture.detectChanges();
    // A token as the browser resolves it (styles.scss is part of the test build).
    const resolved = (token: string): string => {
      const probe = document.createElement('span');
      probe.style.color = `var(${token})`;
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const warning = resolved('--sc-warning');
    expect(warning).not.toBe(resolved('--sc-danger'));
    const chip = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.kpi-delta.bad');
    expect(chip, 'worse delta chip').toBeTruthy();
    expect(getComputedStyle(chip!).color).toBe(warning);
  });

  it('renders a negative delta with a minus sign', () => {
    fixture.componentRef.setInput('cells', [
      {
        ...cells[4],
        delta: { direction: 'down', good: false, pctText: '-19%', raw: -225 },
      },
    ]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const chip = el.querySelector('.kpi-delta')!;
    expect(chip.textContent?.trim()).toBe('−225');
  });

  it('leaves the unit to the value and keeps the chip a bare number', () => {
    fixture.componentRef.setInput('cells', [
      {
        ...cells[5],
        delta: { direction: 'up', good: true, pctText: '+15%', raw: 81 },
      },
    ]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.kpi-value')!.textContent?.trim()).toBe('60/s');
    expect(el.querySelector('.kpi-delta')!.textContent?.trim()).toBe('+81');
  });

  it('shortens a large value to a whole number and shows the precise one as a tooltip (#460)', () => {
    fixture.componentRef.setInput('cells', [
      { ...cells[0], value: 150000.09, delta: { direction: 'up', good: true, pctText: '+1%', raw: 1500.7 } },
      { ...cells[5], value: 60 },
    ]);
    fixture.detectChanges();
    const values = fixture.debugElement.queryAll(By.css('.kpi-value'));
    expect(values[0].nativeElement.textContent.trim()).toBe('150,000');
    expect(values[0].nativeElement.getAttribute('tabindex')).toBe('0');
    expect(values[0].injector.get(ScTooltipDirective).scTooltip()).toBe('150,000.09');
    expect((fixture.nativeElement as HTMLElement).querySelector('.kpi-delta')!.textContent?.trim()).toBe('+1,500');
    // A value the band did not shorten gets no redundant tooltip or tab stop.
    expect(values[1].nativeElement.textContent.trim()).toBe('60/s');
    expect(values[1].nativeElement.hasAttribute('tabindex')).toBe(false);
  });

  it('keeps the value whole and flush right while the label gives way', () => {
    const host: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('cells', cells.map((c) => (c.value != null ? { ...c, value: 150000.09 } : c)));
    fixture.detectChanges();
    const value = host.querySelector<HTMLElement>('.kpi-value')!;
    const cell = value.closest<HTMLElement>('.kpi-cell')!;
    expect(getComputedStyle(value).textOverflow).not.toBe('ellipsis');
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth + 1);
    expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(cell.getBoundingClientRect().right);
  });

  // #460 follow-up: the label used to ellipsise down to one letter ("S…").
  // It now wraps inside its column and stays left of the value.
  it('shows the label in full, left of the value, even beside a large value', () => {
    const host: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('cells', cells.map((c) => (c.value != null ? { ...c, value: 150000.09 } : c)));
    fixture.detectChanges();
    for (const cell of Array.from(host.querySelectorAll<HTMLElement>('.kpi-cell'))) {
      const label = cell.querySelector<HTMLElement>('.kpi-label')!;
      const value = cell.querySelector<HTMLElement>('.kpi-value')!;
      expect(getComputedStyle(label).textOverflow).not.toBe('ellipsis');
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
      expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(value.getBoundingClientRect().left);
    }
  });

  // #546: the number stands on the same height as its name.
  describe('value level with its label (#546)', () => {
    const oneLine = 'DPS';
    const wrapped = 'Shield regeneration';
    const delta: KpiCell['delta'] = { direction: 'up', good: true, pctText: '+20%', raw: 200 };
    const six = (labelKey: string, d: KpiCell['delta']): KpiCell[] =>
      cells.map((c) => ({ ...c, labelKey, value: 1200, format: 'int', gapKey: null, delta: d }));
    const box = (root: Element, sel: string): DOMRect => root.querySelector(sel)!.getBoundingClientRect();
    const middle = (b: DOMRect): number => b.top + b.height / 2;
    const show = (next: KpiCell[]): HTMLElement => {
      fixture.componentRef.setInput('cells', next);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    beforeEach(() => {
      (fixture.nativeElement as HTMLElement).style.width = '1080px';
    });

    for (const [name, labelKey, lines] of [['one-line', oneLine, 1], ['wrapped', wrapped, 2]] as const) {
      it(`centres the value on a ${name} label, and a delta moves nothing`, () => {
        const measure = (d: KpiCell['delta']) => {
          const host = show(six(labelKey, d));
          const label = box(host, '.kpi-label');
          const value = box(host, '.kpi-value');
          const lineHeight = parseFloat(getComputedStyle(host.querySelector('.kpi-label')!).lineHeight);
          expect(Math.round(label.height / lineHeight), 'label lines').toBe(lines);
          expect(Math.abs(middle(value) - middle(label)), 'value vs label centre').toBeLessThanOrEqual(1);
          return { top: value.top, right: value.right, band: box(host, '.kpi-band').height };
        };
        const without = measure(null);
        expect(fixture.nativeElement.querySelector('.kpi-delta')).toBeNull();
        const withDelta = measure(delta);
        expect(fixture.nativeElement.querySelector('.kpi-delta')).toBeTruthy();
        expect(withDelta).toEqual(without);
      });

      it(`keeps the chip inside the cell, clear of value and ${name} label`, () => {
        const host = show(six(labelKey, delta));
        for (const cell of Array.from(host.querySelectorAll<HTMLElement>('.kpi-cell'))) {
          const chip = box(cell, '.kpi-delta');
          const outer = cell.getBoundingClientRect();
          const border = parseFloat(getComputedStyle(cell).borderBottomWidth);
          expect(chip.top).toBeGreaterThanOrEqual(box(cell, '.kpi-value').bottom - 0.1);
          expect(chip.left).toBeGreaterThanOrEqual(box(cell, '.kpi-label').right);
          expect(chip.bottom).toBeLessThanOrEqual(outer.bottom - border);
          expect(chip.right).toBeLessThanOrEqual(outer.right);
        }
      });
    }

    // Before #546 the band stood 50.55px tall (accent cell, fine pointer).
    it('does not make the band taller than it was', () => {
      const host = show(six(wrapped, delta));
      expect(box(host, '.kpi-band').height).toBeLessThanOrEqual(51);
    });
  });

  it('renders no chip at all when the change rounds away to zero', () => {
    fixture.componentRef.setInput('cells', [
      {
        ...cells[5],
        delta: { direction: 'up', good: true, pctText: null, raw: 0.4 },
      },
    ]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.kpi-delta').length).toBe(0);
  });

  it('renders a click-only info icon only for cells that carry a tooltip key', () => {
    fixture.componentRef.setInput('cells', [
      { ...cells[1], tooltipKey: 'codex.kpi.tooltipBurstDps', lowerIsBetter: false, fromPower: false },
      { ...cells[4], tooltipKey: null, lowerIsBetter: false, fromPower: false },
    ]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const infos = el.querySelectorAll('.kpi-info');
    expect(infos.length).toBe(1);
    expect(infos[0].tagName).toBe('BUTTON');
    expect(infos[0].getAttribute('aria-expanded')).toBe('false');
  });

  it('marks a cell the energy dock rewrote', () => {
    fixture.componentRef.setInput('cells', [{ ...cells[1], tooltipKey: null, lowerIsBetter: false, fromPower: true }]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.kpi-cell.from-power')).toBeTruthy();
  });
});
