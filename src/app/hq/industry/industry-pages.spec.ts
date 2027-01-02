import { Type, computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { CommodityPricesService } from '../../codex/commodities/data/commodity-prices.service';
import type { TerminalPrice } from '../../codex/commodities/data/commodity-prices.util';
import { readTerminals } from '../../codex/commodities/data/terminal-places';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { LocaleService } from '../../core/locale/locale.service';
import { HangarService } from '../../hangar/hangar.service';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { FriendsService } from '../../social/friends.service';
import { providePatchDates } from '../../testing/patch-dates';
import { useViewport } from '../../testing/viewport';
import { HqEinsatzService } from '../data/hq-einsatz.service';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqSuppliesService } from '../hq-supplies.service';
import { SammlungService } from '../nachschub/sammlung.service';
import { SharedWorkOrdersService } from '../mining/data/shared-work-orders.service';
import { WorkOrderPricesService } from '../mining/data/work-order-prices.service';
import type { WorkOrder } from '../mining/data/work-order.types';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { MaterialPlaces, placeOptions } from './data/find';
import type { IndustryGear } from './data/gear';
import { IndustryGearService } from './data/industry-gear.service';
import { ORE_STAND } from './data/industry-tables';
import { MaterialUsesService } from './data/material-uses.service';
import { MiningPlacesService } from './data/mining-places.service';
import type { SalvageRun } from './data/salvage';
import { SalvageRunsService } from './data/salvage-runs.service';
import { IndustryFindComponent } from './industry-find.component';
import { IndustryRefineryComponent } from './industry-refinery.component';
import { IndustryRockComponent } from './industry-rock.component';
import { IndustryRunsComponent } from './industry-runs.component';
import { IndustrySellComponent } from './industry-sell.component';
import { IndustryWorthComponent } from './industry-worth.component';
import { IndustryWreckComponent } from './industry-wreck.component';
import { CrewSessionComponent } from './session/crew-session.component';
import { CrewSessionService } from './session/crew-session.service';
import type { CrewSession, CrewSessionState } from './session/crew-session.types';
import { CrewSessionsComponent } from './session/crew-sessions.component';
import { EinsatzSessionsComponent } from './session/einsatz-sessions.component';

const H = 3_600_000;
const none = { resistance: 0, instability: 0, window: 0 };
const GEAR: IndustryGear = {
  lasers: [{ className: 'L1', name: 'Arbor', size: 1, power: 1890, moduleSlots: 1, onlyFor: null, ...none }],
  modules: [{ className: 'M1', name: 'Surge', active: true, power: 1.5, ...none }],
  gadgets: [{ className: 'G1', name: 'Sabir', ...none, resistance: -50 }],
  miners: [{ className: 'MISC_Prospector', name: 'Prospector', crew: 1, nodes: [{ path: 'arm.laser', className: 'L1' }] }],
  salvagers: [{ className: 'DRAK_Vulture', name: 'Vulture', crew: 1, maxRadiusM: 30 }, { className: 'AEGS_Reclaimer', name: 'Reclaimer', crew: 4, maxRadiusM: 120 }],
  wrecks: [{ className: 'AEGS_Gladius', name: 'Gladius', radiusM: 15, massKg: 48552 }, { className: 'BIG', name: 'Big one', radiusM: 200, massKg: null }],
};
const PLACES: Record<string, MaterialPlaces> = {
  gold: { places: [{ system: 'Stanton', parent: 'Hurston', names: ['Aberdeen'], setting: 'surface', areas: ['North'], density: 1, rocks: [{ share: 0.2, of: 'gold', main: true, layers: [{ min: 10, max: 30, steps: [700] }] }] }] },
};
const price = (terminalId: number, sell: number, place: string): TerminalPrice =>
  ({ commodityId: 1, commodity: 'Gold', terminalId, terminal: `T${terminalId}`, system: 'Stanton', place, buy: null, sell, updatedAt: new Date(Date.now() - H).toISOString(), scuBuy: null, scuSell: 40 }) as TerminalPrice;
const order = (over: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 'o1', kind: 'ship', name: 'Night order', status: 'refining', einsatzId: null, crew: [], lines: [{ materialId: 'gold', qty: 12 }], expenses: [], refineryId: 'arc-l1', methodId: null,
  refineStartedAt: new Date(Date.now() - 2 * H).toISOString(), refineMinutes: 60, refineFee: 0, refineFeeTyped: false, refineMinutesTyped: false, shareMode: 'equal', shortfallRule: 'reimburse',
  saleEstimate: 0, soldFor: null, soldAt: null, paidAt: null, createdAt: '2027-01-01T10:00:00Z', updatedAt: '2027-01-01T10:00:00Z', ...over,
});
const session = (over: Partial<CrewSession> = {}): CrewSession => ({
  id: 's1', code: 'ABCD2345', name: 'Night run', kind: 'mining', ownerId: 'u1', einsatzId: 'e1', state: 'open', shareMode: 'equal', revision: 3, createdAt: '2027-01-01T10:00:00Z', changedAt: '2027-01-01T10:00:00Z', ...over,
});
const sessionState = (over: Partial<CrewSession> = {}): CrewSessionState => ({
  session: session(over),
  members: [{ userId: 'u1', name: 'Vera', role: 'pilot', shares: 1, joinedAt: '', leftAt: null }, { userId: 'u2', name: 'Kira', role: 'scout', shares: 1, joinedAt: '', leftAt: null }],
  entries: [
    { id: 'r1', type: 'rock', data: { signal: 7170, mass: 12000, resistance: null, instability: null, materialId: 'gold', rocks: 2, note: 'behind the moon' }, authorId: 'u2', doneAt: null, deletedAt: null, changedAt: '2027-01-01T11:00:00Z', revision: 2 },
    { id: 'j1', type: 'job', data: { refineryId: 'arc-l1', methodId: null, startedAt: '2027-01-01T11:00:00Z', minutes: 60, fee: null, lines: [{ materialId: 'gold', scu: 4, quality: null }] }, authorId: 'u2', doneAt: null, deletedAt: null, changedAt: '2027-01-01T11:00:00Z', revision: 3 },
  ],
});

function fakes() {
  const calls: { name: string; args: unknown[] }[] = [];
  const rec = <T>(name: string, result: T) => (...args: unknown[]) => (calls.push({ name, args }), Promise.resolve(result));
  const noop = () => Promise.resolve();
  const err = () => signal<string | null>(null);
  const orders = signal<readonly WorkOrder[]>([order()]);
  const states = signal<Record<string, CrewSessionState>>({});
  const materials = signal(PLACES);
  const prices = signal([price(1, 6000, 'Area 18'), price(2, 6500, 'Lorville')]);
  return {
    calls,
    places: { materials, signals: signal(null), stand: signal(ORE_STAND), signalStand: signal(ORE_STAND), state: signal('ready'), error: err(), options: computed(() => placeOptions(materials())), systems: signal(['Stanton']), load: rec('places', undefined) },
    gear: { gear: signal<IndustryGear | null>(GEAR), state: signal('ready'), error: err(), stand: signal({ version: '5.0.0', at: '2027-01-01T00:00:00Z' }), load: rec('gear', undefined) },
    hangar: { ships: signal([{ id: 'h1', shipClassName: 'AEGS_Reclaimer', status: 'owned' }]), loadAll: noop, listAllConfigs: () => Promise.resolve([]) },
    prices: {
      prices, terminals: signal(readTerminals([{ id: 1, system: 'Stanton', place: 'Area 18', orbitId: 1 }, { id: 2, system: 'Stanton', place: 'Lorville', orbitId: 2 }])), distances: signal(null), state: signal('ready'), error: err(), load: rec('prices', undefined), loadDistances: noop,
    },
    orders: { orders, state: signal('ready'), error: err(), saveError: err(), byId: (id: string) => orders().find((o) => o.id === id), load: rec('orders', undefined), update: rec('update', true), create: rec('create', order({ id: 'made' })), draft: () => ({ ...order(), crew: [{ id: 'me', name: '', userId: null, isOwner: true, role: 'pilot', shares: 1, paid: false, payout: 0 }] }) },
    shared: { orders: signal([]) },
    runs: { runs: signal<readonly SalvageRun[]>([]), state: signal('ready'), error: err(), saveError: err(), load: noop, start: rec('start', true), save: rec('save', true), remove: rec('remove', true) },
    session: {
      states, mine: signal<readonly CrewSession[]>([]), mineState: signal('ready'), mineError: err(), actionError: err(), jobs: signal([]), me: signal('u1'), stateOf: (id: string) => states()[id] ?? null, loadMine: noop, refresh: rec<string | null>('refresh', null),
      join: rec('join', session()), create: rec('create-session', session()), put: rec('put', true), done: rec('done', true), role: rec('role', true), shares: rec('shares', true), newCode: rec('newCode', true), close: rec('close', true), leave: rec('leave', true), removeMember: rec('removeMember', true), removeEntry: rec('removeEntry', true),
      ofEinsatz: () => Promise.resolve([{ ...session(), members: 3, joined: false }]),
    },
    confirm: { confirm: rec('confirm', true) },
  };
}
let f: ReturnType<typeof fakes>;
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

async function mount<T>(cmp: Type<T>, inputs: Record<string, unknown> = {}, arrange?: (fk: ReturnType<typeof fakes>) => void, url = '/'): Promise<ComponentFixture<T>> {
  f = fakes();
  arrange?.(f);
  const einsatz = { id: 'e1', title: 'Aberdeen Run' };
  TestBed.configureTestingModule({
    imports: [cmp],
    providers: [
      providePatchDates(), provideRouter([{ path: '**', children: [] }]), provideLocationMocks(), provideTranslateService({ fallbackLang: 'de' }),
      { provide: MiningPlacesService, useValue: f.places }, { provide: IndustryGearService, useValue: f.gear }, { provide: HangarService, useValue: f.hangar },
      { provide: CommodityPricesService, useValue: f.prices }, { provide: WorkOrdersService, useValue: f.orders }, { provide: SharedWorkOrdersService, useValue: f.shared },
      { provide: SalvageRunsService, useValue: f.runs }, { provide: CrewSessionService, useValue: f.session }, { provide: ScConfirmService, useValue: f.confirm },
      { provide: AnalyticsService, useValue: { track: () => undefined } }, { provide: BetaService, useValue: { isEnabled: () => signal(true) } },
      { provide: MaterialUsesService, useValue: { usesOf: () => [{ id: 'BP', minQuality: 1 }], load: () => undefined } },
      { provide: HqSuppliesService, useValue: { items: signal([]), load: () => Promise.resolve() } }, { provide: HqInventoryService, useValue: { items: signal([]), loaded: signal(true), load: () => Promise.resolve() } },
      { provide: SammlungService, useValue: { blueprints: signal([]), load: () => Promise.resolve() } },
      { provide: WorkOrderPricesService, useValue: { load: () => Promise.resolve(), priceOf: () => ({ price: 100 }) } },
      { provide: FriendsService, useValue: { graph: signal({ friends: [{ user_id: 'u2' }], incoming: [], outgoing: [] }), load: () => Promise.resolve() } },
      { provide: HqEinsatzService, useValue: { items: signal([einsatz]), upcoming: signal([einsatz]), ready: signal(true) } },
    ],
  });
  const i18n = TestBed.inject(TranslateService);
  i18n.setTranslation('de', de);
  i18n.use('de');
  TestBed.inject(LocaleService).setBrowserSignals({ languages: ['de-DE'] });
  await TestBed.inject(Router).navigateByUrl(url);
  const fx = TestBed.createComponent(cmp);
  for (const [k, v] of Object.entries(inputs)) fx.componentRef.setInput(k, v);
  await turn(fx);
  return fx;
}
async function turn(fx: ComponentFixture<unknown>): Promise<void> {
  fx.detectChanges();
  await settle();
  fx.detectChanges();
  // A key without a text shows as itself.
  expect(text(fx)).not.toMatch(/\b(industry|mining|errors|codex)\.[a-z]/);
}
const host = (fx: ComponentFixture<unknown>) => fx.nativeElement as HTMLElement;
const text = (fx: ComponentFixture<unknown>, sel?: string) => ((sel ? host(fx).querySelector(sel) : host(fx))?.textContent ?? '').replace(/\s+/g, ' ').trim();
const click = async (fx: ComponentFixture<unknown>, sel: string) => { (host(fx).querySelector(sel) as HTMLElement).click(); await turn(fx); };
const type = async (fx: ComponentFixture<unknown>, sel: string, value: string, event = 'input') => {
  const el = host(fx).querySelector(sel) as HTMLInputElement;
  el.value = value;
  el.dispatchEvent(new Event(event));
  await turn(fx);
};
const called = (name: string) => f.calls.filter((c) => c.name === name).map((c) => c.args);
const notes = (over: object) => localStorage.setItem('sc-industry-notes', JSON.stringify(over));

describe('mining and salvage pages', () => {
  beforeEach(() => localStorage.removeItem('sc-industry-notes'));
  afterEach(() => localStorage.removeItem('sc-industry-notes'));

  it('links every step and keeps the activity on the shared ones', async () => {
    const fx = await mount(IndustryRefineryComponent, { for: 'salvage' });
    const hrefs = [...host(fx).querySelectorAll('[data-nav="steps"] a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/hq/mining/wreck', '/hq/mining/refinery?for=salvage', '/hq/mining/sell?for=salvage', '/hq/mining/runs']);
  });

  it('find: ranks places with their share, and names an empty filter', async () => {
    notes({ material: 'gold' });
    const fx = await mount(IndustryFindComponent);
    expect(text(fx, '[data-place="Aberdeen"]')).toContain('20 % der Steine');
    await type(fx, '[data-in="quality"]', '900');
    expect(text(fx, '[data-state="empty"]')).toContain('Mindestqualität');
  });
  it('find: an error can be retried and is no empty list', async () => {
    const fx = await mount(IndustryFindComponent, {}, (fk) => (fk.places.state.set('error'), fk.places.error.set('errors.network')));
    await click(fx, '[data-action="retry"]');
    expect(called('places').length).toBe(2);
    expect(host(fx).querySelector('[data-state="empty"]')).toBeNull();
  });

  it('rock: names the ore of a signal and takes it along', async () => {
    const fx = await mount(IndustryRockComponent);
    await type(fx, '[data-in="signal"]', '7.170');
    expect(text(fx, '[data-hit="gold"]')).toContain('2 Steine');
    await click(fx, '[data-action="take"]');
    expect(TestBed.inject(Router).url).toBe('/hq/mining/worth');
  });
  it('rock: gives no verdict before mass and resistance, then says how it stands', async () => {
    notes({ rigs: [{ ship: 'MISC_Prospector', heads: [{ laser: 'L1', modules: [''] }] }] });
    const fx = await mount(IndustryRockComponent);
    expect(host(fx).querySelector('[data-state="incomplete"]')).not.toBeNull();
    await type(fx, '[data-in="mass"]', '4000');
    await type(fx, '[data-in="resistance"]', '0');
    expect(host(fx).querySelector('[data-block="crack"] .answer')?.getAttribute('data-verdict')).toBe('yes');
    await type(fx, '[data-in="mass"]', '9000');
    expect(host(fx).querySelector('[data-block="crack"] .answer')?.getAttribute('data-verdict')).toBe('tight');
  });

  it('worth: the haul minus the fee, and the order link carries it', async () => {
    notes({ haul: [{ materialId: 'gold', scu: 100, quality: 600 }], fee: 1000, refinery: null });
    const fx = await mount(IndustryWorthComponent);
    expect(text(fx, '[data-block="result"] .verdict')).toBe('551.500 aUEC');
    expect(host(fx).querySelector('[data-link="order"]')?.getAttribute('href')).toMatch(/^\/hq\/mining\/new\?.*gold/);
    expect(host(fx).querySelectorAll('[data-block="stations"] li').length).toBeGreaterThan(0);
  });

  it('sell: the best buyer, linked to its shop', async () => {
    notes({ material: 'gold', sellScu: 10 });
    const fx = await mount(IndustrySellComponent);
    expect(text(fx, '.answer')).toContain('65.000 aUEC für 10 SCU');
    expect(host(fx).querySelectorAll('[data-list="buyers"] a.main').length).toBe(2);
  });

  it('refinery: collects an own job', async () => {
    const fx = await mount(IndustryRefineryComponent);
    expect(text(fx, '[data-station="arc-l1"]')).toContain('Abholbereit');
    await click(fx, '[data-action="collect"]');
    expect(called('update')).toEqual([['o1', { status: 'collected' }]]);
  });

  it('wreck: own ship first, the verdict, and the warning about lost parts', async () => {
    notes({ wreck: 'AEGS_Gladius', salvager: 'DRAK_Vulture' });
    const fx = await mount(IndustryWreckComponent);
    expect(host(fx).querySelector('.answer')?.getAttribute('data-verdict')).toBe('yes');
    expect(text(fx, '[data-list="salvagers"] li')).toContain('Reclaimer');
    expect(text(fx, '[data-basis="measured"]')).toContain('1,5');
    await click(fx, '[data-step="frame"]');
    expect(text(fx)).toContain('verloren');
    await click(fx, '[data-step="parts"]');
    expect(text(fx)).not.toContain('verloren');
  });

  it('run log: starts, adds a wreck, records a sale', async () => {
    const fx = await mount(IndustryRunsComponent);
    await click(fx, '[data-action="start"]');
    expect(called('start').length).toBe(1);
    f.runs.runs.set([
      { id: 'now', startedAt: new Date(Date.now() - H).toISOString(), endedAt: null, shipClass: null, wrecks: [], auec: null },
      { id: 'old', startedAt: '2027-01-01T10:00:00Z', endedAt: '2027-01-01T12:00:00Z', shipClass: null, wrecks: [{ id: 'w', shipClass: 'AEGS_Gladius', label: 'Gladius', rmcScu: 3, cmScu: 1, partsAuec: null }], auec: null },
    ]);
    await turn(fx);
    expect(text(fx, '[data-run="old"]')).toContain('2 SCU/h');
    await type(fx, '[data-in="rmc"]', '2.5');
    await click(fx, '[data-action="add"]');
    await type(fx, '[data-run="old"] input', '50000', 'change');
    expect(called('save').map(([r]) => [(r as SalvageRun).id, (r as SalvageRun).wrecks.length, (r as SalvageRun).auec])).toEqual([['now', 1, null], ['old', 1, 50_000]]);
  });
});

describe('shared session pages', () => {
  it('an invitation fills the code, leaves the address and still waits for the click', async () => {
    const fx = await mount(CrewSessionsComponent, {}, undefined, '/hq/session#ABCD2345');
    expect((host(fx).querySelector('[data-in="code"]') as HTMLInputElement).value).toBe('ABCD-2345');
    expect(TestBed.inject(Router).url).toBe('/hq/session');
    expect(called('join')).toEqual([]);
    await click(fx, '[data-action="join"]');
    expect(called('join')).toEqual([['ABCD2345', null]]);
    expect(TestBed.inject(Router).url).toBe('/hq/session/s1');
  });
  it('starts one for the operation it was opened from', async () => {
    const fx = await mount(CrewSessionsComponent, { einsatz: 'e1' });
    await click(fx, '[data-action="create"]');
    expect(called('create-session')).toEqual([['Aberdeen Run', 'mining', 'e1']]);
  });

  it('shows crew, shares and entries, and lets the host close it', async () => {
    const fx = await mount(CrewSessionComponent, { id: 's1' }, (fk) => fk.session.states.set({ s1: sessionState() }));
    expect(text(fx, '[data-out="code"]')).toBe('ABCD-2345');
    expect(text(fx, '[data-member="u2"] [data-out="share"]')).toBe('50 %');
    expect(text(fx, '[data-entry="r1"]')).toContain('2 × Gold');
    expect(text(fx, '[data-entry="r1"]')).toContain('behind the moon');
    await click(fx, '[data-action="close"]');
    expect([called('confirm').length, called('close')]).toEqual([1, [['s1']]]);
  });
  it('adds a rock with what was typed', async () => {
    const fx = await mount(CrewSessionComponent, { id: 's1' }, (fk) => fk.session.states.set({ s1: sessionState() }));
    expect((host(fx).querySelector('[data-action="add"]') as HTMLButtonElement).disabled).toBe(true);
    await type(fx, '[data-in="signal"]', '3585');
    await click(fx, '[data-action="add"]');
    expect(called('put')).toMatchObject([['s1', { type: 'rock', data: { signal: 3585 } }]]);
  });
  it('a member changes only his own things', async () => {
    const fx = await mount(CrewSessionComponent, { id: 's1' }, (fk) => (fk.session.me.set('u3'), fk.session.states.set({ s1: sessionState() })));
    for (const sel of ['[data-action="close"]', '[data-action="renew"]', '[data-in="mode"]', '[data-entry="r1"] button']) expect(host(fx).querySelector(sel)).toBeNull();
    expect(host(fx).querySelector('[data-action="leave"]')).not.toBeNull();
  });
  it('closed: nothing more to add, and the host turns a job into a work order', async () => {
    const fx = await mount(CrewSessionComponent, { id: 's1' }, (fk) => fk.session.states.set({ s1: sessionState({ state: 'closed', code: null }) }));
    expect(host(fx).querySelector('[data-block="add"]')).toBeNull();
    await click(fx, '[data-action="order"]');
    expect(called('create')).toMatchObject([[{ einsatzId: 'e1', refineryId: 'arc-l1', lines: [{ materialId: 'gold', qty: 4 }] }]]);
    expect(TestBed.inject(Router).url).toBe('/hq/mining/made');
  });
  it('says when there is no such session', async () => {
    const fx = await mount(CrewSessionComponent, { id: 'x' }, (fk) => (fk.session.refresh = () => Promise.resolve('errors.crewSession.not-found')));
    expect(text(fx, '[data-state="error"]')).toContain('Diese Sitzung gibt es nicht');
  });

  it('stands at the operation: own ones open, shared ones lead to joining', async () => {
    const own = await mount(EinsatzSessionsComponent, { einsatzId: 'e1', own: true }, (fk) => fk.session.mine.set([session(), session({ id: 's2', einsatzId: null })]));
    expect([...host(own).querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/hq/session/s1']);
    f.session.mine.set([]);
    await turn(own);
    expect(host(own).querySelector('a')?.getAttribute('href')).toBe('/hq/session?einsatz=e1');
    TestBed.resetTestingModule();
    const shared = await mount(EinsatzSessionsComponent, { einsatzId: 'e1' });
    expect(host(shared).querySelector('a')?.getAttribute('href')).toBe('/hq/session#ABCD2345');
  });
});

describe('mining and salvage pages on a phone', () => {
  useViewport(360, 740);
  const pages: [string, Type<unknown>, Record<string, unknown>][] = [
    ['find', IndustryFindComponent, {}], ['rock', IndustryRockComponent, {}], ['worth', IndustryWorthComponent, {}], ['refinery', IndustryRefineryComponent, {}], ['sell', IndustrySellComponent, {}],
    ['wreck', IndustryWreckComponent, {}], ['runs', IndustryRunsComponent, {}], ['sessions', CrewSessionsComponent, {}], ['session', CrewSessionComponent, { id: 's1' }],
  ];
  for (const [name, cmp, inputs] of pages) {
    it(`${name}: nothing wider than the screen, at most one main action`, async () => {
      notes({ material: 'gold', haul: [{ materialId: 'gold', scu: 100, quality: 600 }], wreck: 'AEGS_Gladius', salvager: 'DRAK_Vulture' });
      const fx = await mount(cmp, inputs, (fk) => fk.session.states.set({ s1: sessionState() }));
      host(fx).style.width = '328px';
      await turn(fx);
      const wide = [...host(fx).querySelectorAll<HTMLElement>('*')].filter((e) => !e.closest('sc-segmented') && e.getBoundingClientRect().right > host(fx).getBoundingClientRect().left + 329).map((e) => `${e.tagName}.${e.className}`);
      expect(wide).toEqual([]);
      expect(host(fx).querySelectorAll('.sc-action--primary').length).toBeLessThanOrEqual(1);
      localStorage.removeItem('sc-industry-notes');
    });
  }
});
