import { Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { AuthService } from '../../auth/auth.service';
import { HqNowRefineryComponent } from '../now/hq-now-refinery.component';
import { LoadState, WorkOrder, WorkOrderCrewMember } from '../mining/data/work-order.types';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { HqStatsPayoutsComponent } from '../stats/hq-stats-payouts.component';
import { HqEinsatzOrdersComponent } from './hq-einsatz-orders.component';
import { openOrders, orderFigure, payoutTotals, refineryTimers } from './hq-crew-orders.util';
import { HqPlanOrdersComponent, PLAN_ORDERS_MAX } from './hq-plan-orders.component';

const NOW = Date.parse('2026-11-30T12:00:00Z');

const member = (id: string, over: Partial<WorkOrderCrewMember> = {}): WorkOrderCrewMember => ({
  id, name: id === 'me' ? '' : id, userId: null, isOwner: id === 'me', role: 'miner', shares: 1, paid: false, payout: 0, ...over,
});

const order = (over: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 'o1', kind: 'ship', name: 'Quantainium Aberdeen', status: 'refining', einsatzId: null,
  crew: [member('me'), member('Kira')], lines: [{ materialId: 'quantanium', qty: 32 }], expenses: [],
  refineryId: 'hur-l2', methodId: 'dinyx', refineStartedAt: new Date(NOW - 30 * 60_000).toISOString(), refineMinutes: 90,
  refineFee: 0, refineFeeTyped: false, refineMinutesTyped: false, shareMode: 'equal', shortfallRule: 'reimburse', saleEstimate: 300_000, soldFor: null, soldAt: null, paidAt: null,
  createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T10:00:00Z', ...over,
});

describe('crew work orders on the HQ pages: the numbers', () => {
  it('names the one number of each status', () => {
    expect(orderFigure(order(), NOW)).toEqual({ kind: 'left', h: 1, m: 0 });
    expect(orderFigure(order({ refineStartedAt: new Date(NOW - 2 * 3_600_000).toISOString() }), NOW)).toEqual({ kind: 'ready' });
    expect(orderFigure(order({ status: 'collected', kind: 'roc' }), NOW)).toEqual({ kind: 'value', amount: 300_000 });
    // sold for 10 000, two equal shares, Kira not paid yet: 5 000 still owed
    expect(orderFigure(order({ status: 'sold', soldFor: 10_000 }), NOW)).toEqual({ kind: 'owed', amount: 5_000 });
    expect(orderFigure(order({ status: 'paid' }), NOW)).toEqual({ kind: 'none' });
  });

  it('F4: a refining salvage order has the timer, the card figure and its place like a mining order', () => {
    const salvage = (over: Partial<WorkOrder> = {}) => order({ id: 's', kind: 'salvage', refineryId: 'nyx-levski', lines: [{ materialId: 'cm-rubble', qty: 40 }], ...over });
    expect(orderFigure(salvage(), NOW)).toEqual({ kind: 'left', h: 1, m: 0 });
    expect(orderFigure(salvage({ status: 'ready' }), NOW)).toEqual({ kind: 'value', amount: 300_000 });
    const t = refineryTimers([salvage(), salvage({ id: 'raw', status: 'collected', methodId: null, refineryId: null, refineStartedAt: null })], NOW);
    expect(t.map((x) => [x.order.id, x.ready, x.leftMs])).toEqual([['s', false, 60 * 60_000]]);
    expect(openOrders([salvage({ id: 'raw', status: 'collected', methodId: null }), salvage()]).map((o) => o.id)).toEqual(['s', 'raw']);
  });

  it('lists open orders only, refinery timers first', () => {
    const list = openOrders([
      order({ id: 'a', status: 'sold', createdAt: '2026-11-30T11:00:00Z' }),
      order({ id: 'b', status: 'paid' }),
      order({ id: 'c', status: 'refining', createdAt: '2026-11-29T11:00:00Z' }),
    ]);
    expect(list.map((o) => o.id)).toEqual(['c', 'a']);
  });

  it('runs a timer for every refining order, the one ready first on top, ready once it ran out', () => {
    const t = refineryTimers([
      order({ id: 'late' }),
      order({ id: 'done', refineStartedAt: new Date(NOW - 5 * 3_600_000).toISOString() }),
      order({ id: 'sold', status: 'sold' }),
      order({ id: 'nostart', refineStartedAt: null }),
    ], NOW);
    expect(t.map((x) => [x.order.id, x.ready])).toEqual([['done', true], ['late', false]]);
    expect(t[1].leftMs).toBe(60 * 60_000);
  });

  it('sums paid-out orders inside the range only: crew totals and the owner profit share', () => {
    const paid = (id: string, daysAgo: number, soldFor: number) =>
      order({ id, status: 'paid', soldFor, refineFee: 1_000, paidAt: new Date(NOW - daysAgo * 86_400_000).toISOString() });
    // 11 000 sold, 1 000 fee back to the owner, 10 000 net in two shares: crew 5 000, own share 5 000
    const t = payoutTotals([paid('a', 2, 11_000), paid('b', 20, 11_000), paid('c', 40, 11_000), order({ id: 'open' })], '30d', NOW);
    expect(t).toEqual({ count: 2, toCrew: 10_000, ownShare: 10_000 });
    expect(payoutTotals([paid('c', 40, 11_000)], '7d', NOW)).toEqual({ count: 0, toCrew: 0, ownShare: 0 });
    // sums past 2 billion stay exact
    expect(payoutTotals([paid('big', 1, 6_000_001_000)], '7d', NOW).toCrew).toBe(3_000_000_000);
  });
});

function fakeOrders(state: LoadState = 'ready', list: readonly WorkOrder[] = []) {
  const orders = signal<readonly WorkOrder[]>(list);
  const loads: number[] = [];
  return {
    orders, state: signal<LoadState>(state), error: signal<string | null>(state === 'error' ? 'errors.generic' : null),
    load: () => (loads.push(1), Promise.resolve()), loads,
    ofEinsatz: (id: string) => orders().filter((o) => o.einsatzId === id),
  };
}

let svc: ReturnType<typeof fakeOrders>;

async function mount<T>(cmp: Type<T>, fake: ReturnType<typeof fakeOrders>, inputs: Record<string, unknown> = {}, signedIn = true): Promise<ComponentFixture<T>> {
  svc = fake;
  TestBed.configureTestingModule({
    imports: [cmp],
    providers: [
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: WorkOrdersService, useValue: fake },
      { provide: AuthService, useValue: { user: signal(signedIn ? { id: 'u1' } : null) } },
    ],
  });
  const translate = TestBed.inject(TranslateService);
  translate.setTranslation('de', de);
  translate.use('de');
  const fx = TestBed.createComponent(cmp);
  for (const [k, v] of Object.entries(inputs)) fx.componentRef.setInput(k, v);
  fx.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  fx.detectChanges();
  return fx;
}

const el = (fx: ComponentFixture<unknown>) => fx.nativeElement as HTMLElement;
const text = (fx: ComponentFixture<unknown>) => el(fx).textContent?.replace(/\s+/g, ' ') ?? '';

describe('HQ Planen: card group "Crew-Auftraege"', () => {
  it('shows the open orders as anchor cards into the order, with the list link and one secondary new-order action', async () => {
    const fx = await mount(HqPlanOrdersComponent, fakeOrders('ready', [order({ refineStartedAt: new Date().toISOString() }), order({ id: 'o2', name: 'Bergung Daymar', kind: 'salvage', status: 'sold', soldFor: 10_000 }), order({ id: 'o3', status: 'paid' })]));
    const cards = [...el(fx).querySelectorAll<HTMLAnchorElement>('a.card')];
    expect(cards.map((a) => a.getAttribute('href'))).toEqual(['/hq/mining/o1', '/hq/mining/o2']);
    expect(text(fx)).toContain('Crew-Aufträge');
    expect(cards[0].textContent).toContain('2 in der Crew');
    expect(cards[0].querySelector('[data-figure="left"]')).not.toBeNull();
    expect(cards[1].querySelector('[data-figure="owed"]')?.textContent).toContain('an die Crew offen');
    expect(el(fx).querySelector('a[data-link="list"]')?.getAttribute('href')).toBe('/hq/mining');
    const add = el(fx).querySelector('a[data-link="new"]')!;
    expect(add.getAttribute('href')).toBe('/hq/mining/new');
    expect(add.getAttribute('tier')).toBe('secondary');
    expect(el(fx).querySelector('[tier="primary"]')).toBeNull();
    expect(svc.loads.length).toBe(1);
  });

  it(`shows at most ${PLAN_ORDERS_MAX} cards and points to the list for the rest`, async () => {
    const many = Array.from({ length: PLAN_ORDERS_MAX + 2 }, (_, i) => order({ id: `o${i}` }));
    const fx = await mount(HqPlanOrdersComponent, fakeOrders('ready', many));
    expect(el(fx).querySelectorAll('a.card').length).toBe(PLAN_ORDERS_MAX);
    expect(text(fx)).toContain('+2 weitere in der Liste');
  });

  it('empty: says so and keeps the way to start one', async () => {
    const fx = await mount(HqPlanOrdersComponent, fakeOrders('ready', [order({ status: 'paid' })]));
    expect(el(fx).querySelector('[data-state="empty"]')?.textContent).toContain('Noch kein Crew-Auftrag');
    expect(el(fx).querySelector('a[data-link="new"]')).not.toBeNull();
  });

  it('error: one quiet line with a retry, never an alert', async () => {
    const fx = await mount(HqPlanOrdersComponent, fakeOrders('error'));
    const line = el(fx).querySelector('[data-state="error"]')!;
    expect(line.getAttribute('role')).toBe('status');
    expect(el(fx).querySelector('[role="alert"]')).toBeNull();
    line.querySelector('button')!.click();
    expect(svc.loads.length).toBe(2);
  });

  it('loading: a status line; signed out: nothing', async () => {
    const fx = await mount(HqPlanOrdersComponent, fakeOrders('loading'));
    expect(el(fx).querySelector('[data-state="loading"]')?.getAttribute('aria-busy')).toBe('true');
    TestBed.resetTestingModule();
    const out = await mount(HqPlanOrdersComponent, fakeOrders('idle'), {}, false);
    expect(el(out).querySelector('section')).toBeNull();
  });
});

describe('HQ Planen: an Einsatz shows the yield of its orders', () => {
  it('lists the linked orders with status and result, each a link to the order', async () => {
    const fx = await mount(HqEinsatzOrdersComponent, fakeOrders('ready', [
      order({ id: 'a', einsatzId: 'e1', status: 'sold', soldFor: 412_000 }),
      order({ id: 'b', einsatzId: 'e1', status: 'refining' }),
      order({ id: 'c', einsatzId: 'e2' }),
    ]), { einsatzId: 'e1' });
    const links = [...el(fx).querySelectorAll<HTMLAnchorElement>('a[data-order]')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/hq/mining/a', '/hq/mining/b']);
    expect(links[0].textContent).toContain('Erlös');
    expect(links[0].querySelector('sc-mining-status')).not.toBeNull();
    expect(links[1].textContent).toContain('geschätzt');
  });

  it('renders nothing without a linked order', async () => {
    const fx = await mount(HqEinsatzOrdersComponent, fakeOrders('ready', [order({ einsatzId: 'e2' })]), { einsatzId: 'e1' });
    expect(el(fx).querySelector('ul')).toBeNull();
  });
});

describe('HQ Jetzt: refinery timers', () => {
  it('one row per refining order with the time left and a link; ready once it ran out', async () => {
    const fx = await mount(HqNowRefineryComponent, fakeOrders('ready', [
      order({ id: 'a' }),
      order({ id: 'b', refineStartedAt: new Date(NOW - 3 * 3_600_000).toISOString() }),
      order({ id: 'c', status: 'sold' }),
    ]), { now: NOW });
    const rows = [...el(fx).querySelectorAll<HTMLAnchorElement>('a[data-order]')];
    expect(rows.map((a) => a.getAttribute('href'))).toEqual(['/hq/mining/b', '/hq/mining/a']);
    expect(rows[0].textContent).toContain('Fertig');
    expect(rows[1].textContent).toContain('noch 1 h 0 min');
    expect(rows[1].textContent).toContain('HUR-L2');
    // the page clock ticks: 61 minutes later "a" is ready too
    fx.componentRef.setInput('now', NOW + 61 * 60_000);
    fx.detectChanges();
    expect(el(fx).querySelectorAll('[data-ready]').length).toBe(2);
  });

  it('nothing while no order is refining, a quiet retry line on a failed load', async () => {
    const fx = await mount(HqNowRefineryComponent, fakeOrders('ready', [order({ status: 'sold' })]), { now: NOW });
    expect(el(fx).textContent?.trim()).toBe('');
    TestBed.resetTestingModule();
    const err = await mount(HqNowRefineryComponent, fakeOrders('error'), { now: NOW });
    expect(el(err).querySelector('[data-state="error"] button')).not.toBeNull();
    expect(el(err).querySelector('[role="alert"]')).toBeNull();
  });
});

describe('HQ Statistik: paid-out totals', () => {
  const paid = (id: string, daysAgo: number) =>
    order({ id, status: 'paid', soldFor: 11_000, refineFee: 1_000, paidAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString() });

  it('shows the crew sum, the own share and the count over the selected range, with a link to the list', async () => {
    const fx = await mount(HqStatsPayoutsComponent, fakeOrders('ready', [paid('a', 2), paid('b', 20)]), { range: '30d' });
    expect(el(fx).querySelector('[data-sum="crew"]')?.textContent?.replace(/\D/g, '')).toBe('10000');
    expect(el(fx).querySelector('[data-sum="own"]')?.textContent?.replace(/\D/g, '')).toBe('10000');
    expect(el(fx).querySelector('[data-sum="count"]')?.textContent?.trim()).toBe('2');
    expect(el(fx).querySelector('a.to')?.getAttribute('href')).toBe('/hq/mining');
    fx.componentRef.setInput('range', '7d');
    fx.detectChanges();
    expect(el(fx).querySelector('[data-sum="count"]')?.textContent?.trim()).toBe('1');
  });

  it('says honestly when nothing was paid out, and retries quietly on a failed load', async () => {
    const fx = await mount(HqStatsPayoutsComponent, fakeOrders('ready', [order()]), { range: '7d' });
    expect(el(fx).querySelector('[data-state="none"]')?.textContent).toContain('kein Crew-Auftrag ausgezahlt');
    TestBed.resetTestingModule();
    const err = await mount(HqStatsPayoutsComponent, fakeOrders('error'), { range: '7d' });
    el(err).querySelector<HTMLButtonElement>('[data-state="error"] button')!.click();
    expect(svc.loads.length).toBe(2);
  });
});
