import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { AnalyticsService } from '../../core/analytics.service';
import { CargoLoad, CargoLoadService } from '../cargo/cargo-load.service';
import type { ShipInterior } from '../codex.types';
import { CodexHoloCargoComponent } from './codex-holo-cargo.component';

const KEY = 'sc-cargo-loads';
/** One hold of 4 x 8 x 2 cells (64 SCU) and a ramp at the stern. */
const INTERIOR = {
  cargoGrids: [{ port: 'a', cls: 'a', pos: [0, 0, 0], dims: [5, 10, 2.5], scu: 64, deck: 'd' }],
  pois: [{ cat: 'ramp', pos: [0, -8, 0], deck: 'd' }], lifts: [], cargoScuLocated: 64, cargoGaps: [],
} as unknown as ShipInterior;
const load = (id: string, over: Partial<CargoLoad> = {}): CargoLoad => ({ id, commodity: 'Gold', scu: 16, sizes: [16], from: 'Area 18', to: 'Lorville', ...over });

type Cmp = ComponentFixture<CodexHoloCargoComponent>;
let events: unknown[];
async function mount(over: { interior?: ShipInterior | null; start?: 'room' | 'pack' | 'route'; gap?: { located: number; total: number } } = {}): Promise<Cmp> {
  events = [];
  TestBed.configureTestingModule({
    imports: [CodexHoloCargoComponent],
    providers: [
      provideRouter([]),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: AnalyticsService, useValue: { track: (...a: unknown[]) => events.push(a) } },
    ],
  });
  const t = TestBed.inject(TranslateService);
  t.setTranslation('de', de);
  t.use('de');
  const fx = TestBed.createComponent(CodexHoloCargoComponent);
  fx.componentRef.setInput('interior', over.interior === undefined ? INTERIOR : over.interior);
  fx.componentRef.setInput('shipClassName', 'TEST_Ship');
  fx.componentRef.setInput('shipScu', 64);
  fx.componentRef.setInput('start', over.start ?? null);
  fx.componentRef.setInput('gap', over.gap ?? null);
  const host = fx.nativeElement as HTMLElement;
  host.style.cssText = 'width: 900px; height: 520px';
  document.body.appendChild(host);
  fx.detectChanges();
  await new Promise((r) => setTimeout(r, 30));
  fx.detectChanges();
  return fx;
}
const el = (fx: Cmp) => fx.nativeElement as HTMLElement;
const boxes = (fx: Cmp) => Array.from(el(fx).querySelectorAll<SVGGElement>('.box'));
const out = (fx: Cmp, name: string) => el(fx).querySelector(`[data-out="${name}"]`)?.textContent?.trim() ?? null;
const type = (fx: Cmp, field: string, value: string) => {
  const i = el(fx).querySelector<HTMLInputElement>(`[data-in="${field}"]`)!;
  i.value = value;
  i.dispatchEvent(new Event('input', { bubbles: true }));
  fx.detectChanges();
};
const key = (fx: Cmp, k: string) => {
  el(fx).querySelector('svg[data-grid]')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  fx.detectChanges();
};

describe('CodexHoloCargoComponent (cargo view of the Holotable)', () => {
  beforeEach(() => localStorage.removeItem(KEY));
  afterEach(() => {
    localStorage.removeItem(KEY);
    document.querySelectorAll('sc-codex-holo-cargo, [ng-version]').forEach((n) => n.remove());
  });

  it('room: names how many boxes of each size fit and fills the plan with the picked size', async () => {
    const fx = await mount();
    const rows = Array.from(el(fx).querySelectorAll<HTMLElement>('.size'));
    expect(rows.map((r) => `${r.dataset['size']}:${r.querySelector('span')!.textContent!.trim()}`)).toEqual(['32:2 ×', '24:2 ×', '16:4 ×', '8:8 ×', '4:16 ×', '2:32 ×', '1:64 ×']);
    expect(boxes(fx).length).toBe(2);
    rows[2].click();
    fx.detectChanges();
    expect(boxes(fx).length).toBe(4);
    expect(el(fx).querySelector('figcaption')!.textContent).toContain('64 von 64 SCU');
  });

  it('draws the boxes up to a level only', async () => {
    const fx = await mount();
    el(fx).querySelector<HTMLElement>('.size[data-size="4"]')!.click();
    fx.detectChanges();
    expect(boxes(fx).length).toBe(16);
    fx.componentInstance['level'].set(1);
    fx.detectChanges();
    expect(boxes(fx).length).toBe(8);
  });

  it('pack: splits an amount into boxes, sums up and says what finds no place', async () => {
    const fx = await mount({ start: 'pack' });
    type(fx, 'own-scu', '40');
    expect(out(fx, 'sum')).toBe('2 Kisten, 40 SCU. Frei: 24 SCU.');
    type(fx, 'own-32', '3');
    expect(out(fx, 'left')).toContain('1 × 32, 1 × 8 SCU');
  });

  it('pack: a box moves by keyboard and by pointer, and "pack again" brings it back', async () => {
    const fx = await mount({ start: 'pack' });
    type(fx, 'own-8', '1');
    const at = () => boxes(fx)[0].querySelector('rect')!.getAttribute('x');
    const start = at();
    key(fx, 'ArrowRight');
    expect(out(fx, 'picked')).toContain('8 SCU');
    key(fx, 'ArrowRight');
    expect(at()).not.toBe(start);
    el(fx).querySelector<HTMLButtonElement>('[data-action="repack"]')!.click();
    fx.detectChanges();
    expect(at()).toBe(start);

    const r = boxes(fx)[0].getBoundingClientRect();
    const svg = el(fx).querySelector('svg[data-grid]')!.getBoundingClientRect();
    const fire = (target: Element, t: string, x: number, y: number) => target.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true }));
    const plan = el(fx).querySelector('.plan')!;
    (plan as HTMLElement).setPointerCapture = () => undefined;
    fire(boxes(fx)[0], 'pointerdown', r.left + 4, r.top + 4);
    fire(plan, 'pointermove', svg.right - 10, svg.bottom - 10);
    fx.detectChanges();
    expect(el(fx).querySelector('.ghost:not(.bad)')).not.toBeNull();
    fire(plan, 'pointerup', svg.right - 10, svg.bottom - 10);
    fx.detectChanges();
    expect(Number(at())).toBeGreaterThan(Number(start));
    expect(el(fx).querySelector('.ghost')).toBeNull();
  });

  it('route: colours the loads by stop, the first stop nearest to the ramp, and lets the order change', async () => {
    localStorage.setItem(KEY, JSON.stringify([load('1'), load('2', { to: 'Orison', commodity: 'Agricium' })]));
    const fx = await mount({ start: 'route' });
    const stops = () => Array.from(el(fx).querySelectorAll('.stops .st b')).map((b) => b.textContent);
    const x = (c: string) => Number(el(fx).querySelector(`.box[data-c="${c}"] rect`)!.getAttribute('x'));
    expect(stops()).toEqual(['Lorville', 'Orison']);
    // The stern is on the right.
    expect(x('0')).toBeGreaterThan(x('1'));
    el(fx).querySelector<HTMLButtonElement>('.stops li:last-child button[aria-label^="Orison früher"]')!.click();
    fx.detectChanges();
    expect(stops()).toEqual(['Orison', 'Lorville']);
    TestBed.inject(CargoLoadService).clear();
    fx.detectChanges();
    expect(el(fx).querySelector('[data-state="no-loads"]')).not.toBeNull();
    expect(el(fx).querySelector('[data-link="routes"]')!.getAttribute('href')).toBe('/codex/trade-routes?ship=TEST_Ship&scu=64');
  });

  it('says what the build does not place, and that the way out is assumed', async () => {
    const fx = await mount({ interior: { ...INTERIOR, pois: [] } as unknown as ShipInterior, gap: { located: 64, total: 96 } });
    expect(out(fx, 'gap')).toBe('64 von 96 SCU verortet');
    expect(el(fx).querySelector('.exit')!.classList).toContain('guess');
    expect(el(fx).textContent).toContain(de.codex.holo.cargo.exitGuess);
  });

  it('counts the picked sub-view', async () => {
    const fx = await mount();
    el(fx).querySelectorAll<HTMLElement>('[data-in="mode"] button')[1].click();
    fx.detectChanges();
    expect(fx.componentInstance.mode()).toBe('pack');
    expect(events).toEqual([['codex:cargo_view_select', { mode: 'pack' }]]);
  });
});
