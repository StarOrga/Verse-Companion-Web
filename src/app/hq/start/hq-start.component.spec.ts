import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { DesktopCapabilityService } from '../../core/desktop-capability.service';
import { SccAppLauncherService } from '../../desktop/scc-app-launcher.service';
import { HangarService } from '../../hangar/hangar.service';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqOwnershipService } from '../hq-ownership.service';
import { NachschubFocusService } from '../nachschub/nachschub-focus.service';
import { BLUEPRINT_PLACE } from '../nachschub/sammlung.model';
import { NachschubService } from '../nachschub/nachschub.service';
import { HqAppConnectionService } from '../now/hq-app-connection.service';
import type { HqAppStatus } from '../now/hq-app-status.util';
import { HqLiveService } from '../now/hq-live.service';
import { fakeSupabase } from '../../testing/fake-supabase';
import type { HqInsight } from './hq-insights';
import { agoText, clockText, durationParts, signedText } from './hq-start-format';
import { HqStartInsightsService } from './hq-start-insights.service';
import { HqStartComponent } from './hq-start.component';

const DAY = 86_400_000;
const K = 'hq.start.insights.';

interface Setup {
  ships?: number;
  items?: { location: string; name: string }[];
  /** Age in days of the one inventory count; none = no count. */
  countAgeDays?: number;
  /** Place of that count, when it is not the stocked one. */
  countAt?: string;
  /** The stock read failed (nothing loaded). */
  invError?: string;
  live?: boolean;
  app?: HqAppStatus;
  lastSign?: string | null;
  canInstall?: boolean;
  /** Active Operations: positions done/total and planned Einsätze. */
  ops?: { id: string; name: string; done: number; total: number; einsaetze: number; type?: string }[];
  nsLoaded?: boolean;
  nsError?: string | null;
  hangarError?: string | null;
  insights?: HqInsight[];
  insightsLoaded?: boolean;
  insightsError?: string | null;
}

const insight = (id: HqInsight['id'], score: number, warn = false): HqInsight => ({
  id,
  label: 'trend',
  line: { key: K + id, params: { n: 3 } },
  basis: { key: K + id + 'Basis', params: {} },
  warn,
  score,
});

function providers(o: Setup) {
  const ops = o.ops ?? [];
  const track = vi.fn().mockName('track');
  const loadInsights = vi.fn().mockName('loadInsights');
  const reload = vi.fn().mockName('reload');
  const launcher = {
    launch: () => Promise.resolve(false),
    launchedBefore: () => true,
    downloadInstaller: vi.fn().mockName('downloadInstaller'),
    rememberLaunch: vi.fn().mockName('rememberLaunch'),
    remembered: signal(true),
  };
  const liveState = o.live
    ? { presence: { at: new Date().toISOString(), gameRunning: true }, location: { name: 'Stanton4_NewBabbage', system: 'Stanton' }, currentShip: { name: 'Cutlass Black' }, contracts: [{ missionId: 'm1', name: 'Bounty: Ruto' }, { missionId: 'm2', name: 'Delivery' }] }
    : null;
  return {
    track,
    loadInsights,
    reload,
    launcher,
    list: [
      provideRouter([{ path: '**', children: [] }]),
      provideTranslateService(),
      fakeSupabase().provider,
      { provide: BetaService, useValue: { isEnabled: () => signal(true) } },
      { provide: AnalyticsService, useValue: { track } },
      { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
      { provide: DesktopCapabilityService, useValue: { canInstall: signal(o.canInstall ?? true) } },
      { provide: SccAppLauncherService, useValue: launcher },
      {
        provide: HangarService,
        useValue: {
          ships: signal(Array.from({ length: o.ships ?? 4 }, (_, i) => ({ id: `s${i}`, status: 'owned' }))),
          roleLoadouts: signal([{ id: 'r1' }]),
          error: signal(o.hangarError ?? null),
          loadAll: () => Promise.resolve(),
        },
      },
      { provide: HqOwnershipService, useValue: { configs: signal([]) } },
      {
        provide: HqInventoryService,
        useValue: {
          snapshots: signal(o.countAgeDays === undefined ? [] : [{ location: o.countAt ?? 'Stanton4_NewBabbage', taken_at: new Date(Date.now() - o.countAgeDays * DAY - 3_600_000).toISOString() }]),
          items: signal(o.invError ? [] : (o.items ?? [{ location: 'Stanton4_NewBabbage', name: 'Medpen' }]).map((i) => ({ ...i, class_name: null, qty: 1, unit: 'pcs' }))),
          error: signal(o.invError ?? null),
          loaded: signal(!o.invError),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: NachschubService,
        useValue: {
          active: signal(ops),
          packages: signal(ops),
          loaded: signal(o.nsLoaded ?? true),
          error: signal(o.nsError ?? null),
          ensureLoaded: () => Promise.resolve(),
          reload,
          evaluation: (id: string) => ({ progress: { done: ops.find((x) => x.id === id)!.done, total: ops.find((x) => x.id === id)!.total } }),
          linesOf: () => [],
          einsatzProgress: (id: string) => ({ done: 0, total: ops.find((x) => x.id === id)!.einsaetze }),
        },
      },
      { provide: NachschubFocusService, useValue: { selected: signal(ops[0] ?? null) } },
      { provide: HqLiveService, useValue: { state: signal(liveState), events: signal([]), stateUpdatedAt: signal(null) } },
      {
        provide: HqAppConnectionService,
        useValue: {
          gameLive: signal(!!o.live),
          status: signal<HqAppStatus>(o.live ? 'tracking' : (o.app ?? 'off')),
          settled: signal(true),
          lastSignAt: signal(o.lastSign === undefined ? new Date(Date.now() - 22 * DAY).toISOString() : o.lastSign),
        },
      },
      {
        provide: HqStartInsightsService,
        useValue: { insights: signal(o.insights ?? []), loaded: signal(o.insightsLoaded ?? true), error: signal(o.insightsError ?? null), loading: signal(false), load: loadInsights },
      },
    ],
  };
}

async function mount(o: Setup = {}) {
  const p = providers(o);
  TestBed.configureTestingModule({ providers: p.list });
  const f = TestBed.createComponent(HqStartComponent);
  f.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const card = el.querySelector('sc-hq-start-next') as HTMLElement;
  const col = (name: string) => el.querySelector(`[data-col="${name}"]`) as HTMLElement;
  const band = el.querySelector('sc-hq-start-band') as HTMLElement;
  return { f, el, card, col, band, ...p };
}

const primaries = (el: HTMLElement) => Array.from(el.querySelectorAll('.sc-action--primary'));

describe('HqStartComponent (HQ redesign: Next step, Storage and Plan, statistics banner)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('builds the page in the mock\'s order: title row with the search slot, Next-step card, two columns, banner', async () => {
    const { el } = await mount({ countAgeDays: 22 });
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelector('h1')?.textContent).toContain('hq.start.title');
    expect(el.querySelector('header [data-stage-slot][data-stage-inline]')).not.toBeNull();
    const order = Array.from(el.querySelectorAll('.wrap > *')).map((n) => n.tagName.toLowerCase());
    expect(order).toEqual(['header', 'sc-hq-start-next', 'sc-hq-start-columns', 'sc-hq-start-band']);
    expect(Array.from(el.querySelectorAll('[data-col]')).map((c) => c.getAttribute('data-col'))).toEqual(['storage', 'plan']);
  });

  it('has no eyebrow, no tab row, no Now band, no news and no floating app pill', async () => {
    const { el } = await mount({ countAgeDays: 22, insights: [insight('gap', 90)] });
    expect(el.querySelector('.kicker-hero, .eyebrow, sc-hq-nav, sc-hq-live-ticker, [data-tile="jetzt"]')).toBeNull();
    expect(el.textContent).not.toContain('news');
    expect(el.querySelector('a[href^="/verse"], a[href*="news"]')).toBeNull();
  });

  describe('Next-step card: one primary, Now first', () => {
    it('game live: where you are and what runs, primary "Open Now", status "Live · as of …"', async () => {
      const { card, el, track } = await mount({ live: true, countAgeDays: 22, ops: [{ id: 'n1', name: 'Op', done: 0, total: 1, einsaetze: 0 }] });
      expect(card.querySelector('[data-step]')?.getAttribute('data-step')).toBe('now');
      expect(card.querySelector('h2')?.textContent).toContain('hq.start.next.now.at');
      expect(card.querySelector('.sub')?.textContent).toContain('hq.start.next.now.ship');
      expect(card.querySelector('.sub')?.textContent).toContain('hq.start.next.now.contract');
      expect(card.querySelector('.why')?.getAttribute('data-app')).toBe('live');
      expect(card.querySelector('.why')?.textContent).toContain('hq.start.next.why.live');
      const go = card.querySelector<HTMLAnchorElement>('a.go')!;
      expect(go.getAttribute('href')).toBe('/hq/now');
      expect(go.textContent).toContain('hq.start.next.now.go');
      expect(primaries(el).length).toBe(1);
      go.addEventListener('click', (e) => e.preventDefault(), { once: true });
      go.click();
      expect(track).toHaveBeenCalledWith('hq:next_step_select', { step: 'now', action: 'open' });
    });

    it('app off and a stale count: the age in the warning colour, primary starts the app, status "App off · last seen …"', async () => {
      const { card, el } = await mount({ countAgeDays: 22 });
      expect(card.querySelector('[data-step]')?.getAttribute('data-step')).toBe('stale');
      expect(card.querySelector('h2 span.warn')?.textContent).toContain('hq.start.next.stale.age');
      expect(card.querySelector('.sub')?.textContent).toContain('hq.start.next.stale.sub.launch');
      expect(card.querySelector('.why')?.getAttribute('data-app')).toBe('off');
      expect(card.querySelector('.why')?.textContent).toContain('hq.start.next.why.off');
      const launch = card.querySelector('sc-hq-app-launch a')!;
      expect(launch.classList).toContain('sc-action--primary');
      expect(launch.textContent).toContain('hq.start.next.stale.launch');
      expect(primaries(el).length).toBe(1);
    });

    it('a device that cannot run the app recounts by hand: a real anchor to Storage', async () => {
      const { card, el } = await mount({ countAgeDays: 22, canInstall: false });
      expect(card.querySelector('sc-hq-app-launch')).toBeNull();
      const go = card.querySelector<HTMLAnchorElement>('a.go')!;
      expect(go.getAttribute('href')).toBe('/hq/storage?bestand=inventar');
      expect(go.textContent).toContain('hq.start.next.stale.manual');
      expect(card.querySelector('.sub')?.textContent).toContain('hq.start.next.stale.sub.manual');
      expect(primaries(el).length).toBe(1);
    });

    it('the app never connected: the stale step offers the download, status says so', async () => {
      const { card } = await mount({ countAgeDays: 22, app: 'missing', lastSign: null });
      expect(card.querySelector('.why')?.getAttribute('data-app')).toBe('missing');
      expect(card.querySelector('sc-hq-app-launch a')?.textContent).toContain('hq.app.downloadCta');
    });

    it('entries without a place are the Storage step when the count is fresh', async () => {
      const { card } = await mount({ countAgeDays: 1, items: [{ location: '', name: 'A' }, { location: ' ', name: 'B' }, { location: 'Area18', name: 'C' }] });
      expect(card.querySelector('[data-step]')?.getAttribute('data-step')).toBe('unplaced');
      // Storage has no "without a place" filter: the step says where they are and opens the inventory, no more.
      expect(card.querySelector('a.go')?.textContent).toContain('hq.start.next.unplaced.go');
      expect(card.querySelector('a.go')?.getAttribute('href')).toBe('/hq/storage?bestand=inventar');
    });

    it('then Plan: an Operation without Einsätze is proposed from the card, and only from the card', async () => {
      const { card, col, el } = await mount({ countAgeDays: 1, ops: [{ id: 'n1', name: 'Hull C run', done: 0, total: 1, einsaetze: 0 }] });
      expect(card.querySelector('[data-step]')?.getAttribute('data-step')).toBe('plan');
      const go = card.querySelector<HTMLAnchorElement>('a.go')!;
      expect(go.getAttribute('href')).toBe('/hq/plan?propose=n1');
      expect(col('plan').querySelector('a.act')).toBeNull();
      expect(primaries(el).length).toBe(1);
    });

    it('nothing to do: the calm all-set state without a primary action', async () => {
      const { card, el } = await mount({ countAgeDays: 1, ops: [{ id: 'n1', name: 'Op', done: 1, total: 2, einsaetze: 2 }] });
      expect(card.querySelector('[data-step]')?.getAttribute('data-step')).toBe('clear');
      expect(card.querySelector('h2')?.textContent).toContain('hq.start.next.clear.title');
      expect(card.querySelector('.go')).toBeNull();
      expect(primaries(el).length).toBe(0);
    });

    it('never holds a second candidate: one title, one action', async () => {
      const { card } = await mount({ live: true, countAgeDays: 22, items: [{ location: '', name: 'A' }], ops: [{ id: 'n1', name: 'Op', done: 0, total: 1, einsaetze: 0 }] });
      expect(card.querySelectorAll('h2').length).toBe(1);
      expect(card.querySelectorAll('.go').length).toBe(1);
    });
  });

  describe('Storage and Plan columns', () => {
    it('Storage is one real anchor with ships, sets, items, the top place and the stale count as a warning', async () => {
      const { col } = await mount({ ships: 4, countAgeDays: 22, items: [{ location: 'Stanton4_NewBabbage', name: 'A' }, { location: 'Stanton4_NewBabbage', name: 'B' }, { location: 'Area18', name: 'C' }] });
      const s = col('storage');
      expect(s.tagName).toBe('A');
      expect(s.getAttribute('href')).toBe('/hq/storage');
      expect(Array.from(s.querySelectorAll('.figs b')).map((b) => b.textContent?.trim())).toEqual(['4', '1', '3']);
      expect(s.querySelector('.line b')?.textContent).toBe('New Babbage');
      expect(s.querySelector('.line')?.textContent).toContain('microTech');
      expect(s.querySelector('.line.warn')?.textContent).toContain('hq.start.bestand.stale');
      expect(s.querySelector('a')).toBeNull();
    });

    it('Plan shows the Operation with its progress, "Propose Einsätze" as a secondary step and the way to planning', async () => {
      const { col } = await mount({ countAgeDays: 22, ops: [{ id: 'n1', name: 'Op', done: 0, total: 1, einsaetze: 0 }] });
      const p = col('plan');
      expect(p.querySelector('.n')?.textContent?.trim()).toBe('1');
      // The Operation's name is the column's title line, above the progress bar, also with one Operation (mock r5-d2-s1).
      const name = p.querySelector('[data-op-name]')!;
      expect(name.textContent).toBe('Op');
      expect(name.compareDocumentPosition(p.querySelector('.prog')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(p.querySelector('.prog b')?.textContent).toBe('0/1');
      expect(p.querySelector('.line')?.textContent).toContain('hq.panel.noEinsaetze');
      const act = p.querySelector<HTMLAnchorElement>('a.act')!;
      expect(act.classList).toContain('sc-action--secondary');
      expect(act.getAttribute('href')).toBe('/hq/plan?propose=n1');
      expect(p.querySelector('a.more')?.getAttribute('href')).toBe('/hq/plan');
    });

    it('an event Operation or one with Einsätze offers no proposal', async () => {
      const a = await mount({ countAgeDays: 22, ops: [{ id: 'n1', name: 'Op', done: 0, total: 2, einsaetze: 3 }] });
      expect(a.col('plan').querySelector('a.act')).toBeNull();
      expect(a.col('plan').querySelector('.line')?.textContent).toContain('hq.start.plan.einsaetze');
      TestBed.resetTestingModule();
      const b = await mount({ countAgeDays: 22, ops: [{ id: 'n1', name: 'Ev', done: 0, total: 2, einsaetze: 0, type: 'event' }] });
      expect(b.col('plan').querySelector('a.act')).toBeNull();
    });

    it('ships do not hide a failed stock read: error with retry, and the card does not say all set', async () => {
      const { col, card } = await mount({ ships: 4, invError: 'errors.hq.stock' });
      expect(col('storage').querySelector('[role="alert"]')?.textContent).toContain('errors.hq.stock');
      expect(card.querySelector('[data-step]')?.getAttribute('data-step')).toBe('failed');
    });

    it('an old blueprint list or the count of an emptied place is no stale count', async () => {
      for (const countAt of [BLUEPRINT_PLACE, 'Area18']) {
        const { col, card } = await mount({ countAgeDays: 22, countAt });
        expect(card.querySelector('[data-step]')?.getAttribute('data-step')).toBe('clear');
        expect(col('storage').querySelector('.warn')).toBeNull();
        TestBed.resetTestingModule();
      }
    });

    it('a failed load is an error with retry, never the empty state', async () => {
      const { col, reload } = await mount({ nsLoaded: false, nsError: 'errors.hq.x' });
      const p = col('plan');
      expect(p.querySelector('[role="alert"]')?.textContent).toContain('errors.hq.x');
      expect(p.textContent).not.toContain('hq.start.planen.empty');
      const retry = p.querySelector<HTMLButtonElement>('button[data-retry]')!;
      expect(retry.classList).toContain('sc-action--secondary');
      retry.click();
      expect(reload).toHaveBeenCalled();
    });
  });

  describe('statistics banner', () => {
    it('shows the three most relevant insights: one lead in display type, two beside it, "Stats ›" to the page', async () => {
      const { band, loadInsights } = await mount({ countAgeDays: 22, insights: [insight('gap', 90), insight('missionsTrend', 80, true), insight('bestPeriod', 55), insight('balance', 30)] });
      expect(loadInsights).toHaveBeenCalled();
      expect(band.querySelector('.lead [data-insight]')?.getAttribute('data-insight')).toBe('gap');
      expect(band.querySelector('.lead-line')?.textContent).toContain(K + 'gap');
      expect(band.querySelector('.lead .basis')?.textContent).toContain(K + 'gapBasis');
      expect(Array.from(band.querySelectorAll('.rest > li')).map((li) => li.getAttribute('data-insight'))).toEqual(['missionsTrend', 'bestPeriod']);
      expect(band.querySelector('.rest .line.warn')).not.toBeNull();
      expect(band.textContent).not.toContain(K + 'balance');
      expect(band.querySelector('a.more')?.getAttribute('href')).toBe('/hq/stats');
      // quieter than the Next-step card: no action in it
      expect(band.querySelector('.sc-action, button')).toBeNull();
    });

    it('no statistics yet: one quiet line that says so, no frame and no figure', async () => {
      const { band } = await mount({ countAgeDays: 22, insights: [] });
      expect(band.querySelector('.band')).toBeNull();
      expect(band.querySelector('[data-empty]')?.textContent).toContain(K + 'empty');
      expect(band.querySelector('a.more')?.getAttribute('href')).toBe('/hq/stats');
    });

    it('a failed read is an error with retry, not the empty line', async () => {
      const { band, loadInsights } = await mount({ insights: [], insightsLoaded: false, insightsError: 'errors.hq.stats' });
      expect(band.querySelector('[role="alert"]')?.textContent).toContain('errors.hq.stats');
      expect(band.querySelector('[data-empty]')).toBeNull();
      loadInsights.mockClear();
      const retry = band.querySelector<HTMLButtonElement>('button[data-retry]')!;
      expect(retry.classList).toContain('sc-action--secondary');
      retry.click();
      expect(loadInsights).toHaveBeenCalled();
    });
  });
});

describe('HQ Start formatting helpers', () => {
  const now = Date.parse('2026-11-01T12:00:00Z');

  it('agoText takes the largest unit that fits', () => {
    expect(agoText('2026-11-01T11:40:00Z', 'en', now)).toBe('20 minutes ago');
    expect(agoText('2026-11-01T07:00:00Z', 'en', now)).toBe('5 hours ago');
    expect(agoText('2026-10-30T12:00:00Z', 'en', now)).toBe('2 days ago');
    expect(agoText('2026-10-31T12:00:00Z', 'de', now)).toBe('gestern');
  });

  it('formats a clock time, a duration and a signed number', () => {
    expect(clockText('2026-11-01T12:05:00Z', 'en')).toMatch(/\d{2}:05/);
    expect(durationParts(95 * 60_000)).toEqual({ h: 1, m: 35 });
    expect(signedText(1200, 'en')).toBe('+1,200');
    expect(signedText(-300, 'en')).toBe('−300');
    expect(signedText(0, 'en')).toBe('0');
  });
});
