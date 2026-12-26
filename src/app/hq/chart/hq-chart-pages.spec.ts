import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { fakeSupabase } from '../../testing/fake-supabase';
import { bucketKeys } from '../data/hq-stats.service';
import { HqLiveService } from '../now/hq-live.service';
import { HqLiveStore } from '../now/hq-live.store';
import { buildPlaces } from './hq-chart-places';
import { HqChartNowComponent } from './hq-chart-now.component';
import { HqChartShelfComponent } from './hq-chart-shelf.component';
import { HqChartStatsComponent } from './hq-chart-stats.component';
import { HqChartService } from './hq-chart.service';
import { HqPlacesService } from './hq-places.service';

const row = (location: string, name: string) => ({ location, name, class_name: name, qty: 1, unit: 'pcs' as const });
const joined = buildPlaces({ items: [row('Lorville', 'Gold'), row('Area18', 'Iron'), row('Area18', 'Tin')], snapshots: [], steps: [], refinery: [], here: null, now: Date.now() });

describe('star chart view: Storage shelf', () => {
  function mount(ort?: string) {
    const q = new BehaviorSubject(convertToParamMap(ort ? { ort } : {}));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideTranslateService(),
        { provide: ActivatedRoute, useValue: { queryParamMap: q, snapshot: { queryParamMap: q.value } } },
        { provide: HqPlacesService, useValue: { places: signal(joined.places), stops: signal([]), byKey: signal(new Map()), current: signal(null), selected: signal(null), select: () => undefined } },
      ],
    });
    const f = TestBed.createComponent(HqChartShelfComponent);
    f.detectChanges();
    return f;
  }
  const slots = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLAnchorElement>('a.slot'));

  it('each place is a link that filters the stock, the fullest first, with everything in front', () => {
    const el = mount().nativeElement as HTMLElement;
    expect(slots(el).map((a) => a.querySelector('.num')?.textContent)).toEqual(['3', '2', '1']);
    expect(slots(el)[1].getAttribute('href')).toContain('ort=Area18');
    expect(slots(el)[0].getAttribute('aria-current')).toBe('true');
  });

  it('the filtered place is marked and leads back to all places', () => {
    const el = mount('Lorville').nativeElement as HTMLElement;
    const on = slots(el).filter((a) => a.hasAttribute('aria-current'));
    expect(on).toHaveLength(1);
    expect(on[0].textContent).toContain('Lorville');
    expect(on[0].getAttribute('href')).not.toContain('ort=');
  });

  it('gives the stage one slot per planet and takes them back when it leaves', async () => {
    const f = mount();
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    f.componentInstance['measure']();
    const chart = TestBed.inject(HqChartService);
    expect(chart.mode()).toBe('slots');
    expect(chart.slots().map((s) => s.body)).toHaveLength(2);
    expect(chart.window()).not.toBeNull();
    f.destroy();
    expect(chart.slots()).toEqual([]);
    expect(chart.window()).toBeNull();
  });
});

describe('star chart view: Stats', () => {
  async function mount(data: Record<string, unknown>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideTranslateService({ fallbackLang: 'en' }),
        { provide: SupabaseClientProvider, useValue: { client: { rpc: vi.fn().mockResolvedValue({ data, error: null }) } } },
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: HqLiveService, useValue: { state: signal(null), events: signal([]) } },
        { provide: HqLiveStore, useValue: { fetchEventsOfTypes: async () => [] } },
        { provide: HqPlacesService, useValue: { places: signal([]), stops: signal([]), byKey: signal(new Map()), current: signal(null), selected: signal(null), clock: signal(0) } },
      ],
    });
    const f = TestBed.createComponent(HqChartStatsComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }

  it('the aUEC result leads, the eight other figures stand beside it, each opens its table', async () => {
    const [before, now] = bucketKeys('30d', 'week').slice(-2);
    const series = [{ bucket: before, value: -50 }, { bucket: now, value: 150 }];
    const f = await mount({ bucket: 'week', auec: { earned: 200, spent: 100, net: 100, series }, missions: { total: 2, series: [] } });
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.lead .big')?.textContent).toBe('+100');
    expect(el.querySelectorAll('.list .row')).toHaveLength(8);
    // A loss hangs under the line: it is not lost in a bar that only grows.
    expect(el.querySelectorAll('.lead-bars .bar.down')).toHaveLength(1);
    el.querySelector<HTMLButtonElement>('.lead')!.click();
    f.detectChanges();
    const rows = Array.from(document.querySelectorAll('sc-popup tbody tr')).map((r) => r.textContent?.trim());
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('-50');
  });

  it('nothing recorded: sample figures that cannot be opened, under the note that says so', async () => {
    const el = (await mount({})).nativeElement as HTMLElement;
    expect(el.querySelector('.overlay')).not.toBeNull();
    expect(el.querySelector('.lead')?.hasAttribute('inert')).toBe(true);
    expect(el.querySelector('.list')?.hasAttribute('inert')).toBe(true);
  });
});

describe('star chart view: Now', () => {
  function mount(state: Record<string, unknown> | null, before: (c: HqChartNowComponent) => void = () => undefined) {
    const live = { state: signal(state), stateUpdatedAt: signal(null), events: signal([]), loaded: signal(true), error: signal(null), hasMore: signal(false), toast: signal(null), connected: signal(true), refresh: () => undefined, loadMore: async () => undefined, undo: () => undefined, undoable: () => false, dismissToast: () => undefined };
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateService(), fakeSupabase().provider, { provide: HqLiveService, useValue: live }] });
    const f = TestBed.createComponent(HqChartNowComponent);
    before(f.componentInstance);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('names the place, and has one primary action at most', () => {
    const el = mount({ location: { name: 'Stanton4_NewBabbage', system: 'Stanton' } });
    expect(el.querySelector('.where')?.textContent).toContain('New Babbage');
    expect(el.querySelectorAll('[tier="primary"]').length).toBeLessThanOrEqual(1);
  });

  it('only a stop the chart has a place for can be pressed', () => {
    const spot = joined.places.find((p) => p.name === 'Lorville')!;
    TestBed.overrideProvider(HqPlacesService, { useValue: { byKey: signal(new Map([[spot.key, spot]])), selected: signal(null), current: signal(null), clock: signal(0), game: signal(null), heardAt: signal(0), places: signal([spot]), stops: signal([]), select: () => undefined, load: () => undefined, shown: signal(null) } });
    const rail = signal([
      { key: 'gone', place: 'Area18', steps: [], state: 'done', shared: null },
      { key: spot.key, place: 'Lorville', steps: [], state: 'now', shared: null },
      { key: null, place: null, steps: [], state: 'todo', shared: null },
    ]);
    const el = mount({ location: { name: 'Lorville', system: 'Stanton' } }, (c) => Object.defineProperty(c, 'rail', { value: rail }));
    expect([...el.querySelectorAll<HTMLButtonElement>('.stop')].map((b) => b.disabled)).toEqual([true, false, true]);
  });

  it('without the app it says what to do', () => {
    expect(mount(null).querySelector('sc-hq-app-launch')).not.toBeNull();
  });
});
