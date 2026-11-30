import { Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { BetaService } from '../../core/beta.service';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ShellChromeService } from '../../shell/fusion-bar/shell-chrome.service';
import { FriendsService } from '../../social/friends.service';
import { HqEinsatzService } from '../data/hq-einsatz.service';
import { hqPageOfUrl } from '../hq-routes';
import { estimateRefinery } from './data/work-order-payout';
import { WorkOrderPricesService } from './data/work-order-prices.service';
import { materialById } from './data/work-order-reference';
import { LoadState, SharedWorkOrder, WorkOrder, WorkOrderCrewMember, WorkOrderShare } from './data/work-order.types';
import { SharedWorkOrdersService } from './data/shared-work-orders.service';
import { WorkOrdersService } from './data/work-orders.service';
import { MiningOrderEditComponent } from './mining-order-edit.component';
import { MiningOrderComponent } from './mining-order.component';
import { MiningOrdersComponent } from './mining-orders.component';
import { MiningPayoutTableComponent } from './mining-payout-table.component';

const member = (id: string, over: Partial<WorkOrderCrewMember> = {}): WorkOrderCrewMember => ({
  id, name: id === 'me' ? '' : id, userId: null, isOwner: id === 'me', role: 'miner', shares: 1, paid: false, payout: 0, ...over,
});

const order = (over: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 'o1', kind: 'ship', name: 'Quantainium Aberdeen', status: 'refining', einsatzId: null,
  crew: [member('me'), member('Kira', { userId: 'u-kira' }), member('Gast Tom')],
  lines: [{ materialId: 'quantanium', qty: 32 }], expenses: [], refineryId: null, methodId: null,
  refineStartedAt: new Date().toISOString(), refineMinutes: 60, refineFee: 0, shareMode: 'equal', shortfallRule: 'reimburse',
  saleEstimate: 300_000, soldFor: null, soldAt: null, paidAt: null, createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T10:00:00Z',
  ...over,
});

const sharedOrder = (over: Partial<SharedWorkOrder> = {}): SharedWorkOrder => ({
  id: 's1', kind: 'ship', name: 'Shared run', status: 'sold', lines: [{ materialId: 'quantanium', qty: 10 }], refineryId: null, methodId: null,
  refineStartedAt: null, refineMinutes: 0, shareMode: 'equal', shortfallRule: 'split', saleEstimate: 0, soldFor: 1000, refineFee: 0,
  expensesTotal: 4000, crewCount: 3, ownerId: 'u-owner', ownerName: 'Vera', ownerHandle: 'vera', sharedAt: '2026-11-30T10:00:00Z',
  createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T11:00:00Z', myRole: 'turret', myShares: 1, myPayout: -1000, myPaid: false,
  myReceivedAt: null, ...over,
});

/** Fakes of the data layer: signals the test drives, recorded calls. */
function fakes() {
  const calls: { name: string; args: unknown[] }[] = [];
  const rec = (name: string, result: unknown) => (...args: unknown[]) => (calls.push({ name, args }), Promise.resolve(result));
  const orders = signal<readonly WorkOrder[]>([]);
  const own = {
    orders, state: signal<LoadState>('ready'), error: signal<string | null>(null), saveError: signal<string | null>(null),
    shares: signal<ReadonlyMap<string, readonly WorkOrderShare[]>>(new Map()),
    byId: (id: string) => orders().find((o) => o.id === id),
    load: rec('load', undefined), create: rec('create', null), update: rec('update', true), markSold: rec('markSold', true),
    share: rec('share', true), remove: rec('remove', true),
    draft: () => ({ ...order(), id: undefined, crew: [member('me', { role: 'pilot' })], lines: [], refineStartedAt: null, refineMinutes: 0, saleEstimate: 0 }),
  };
  const sharedList = signal<readonly SharedWorkOrder[]>([]);
  const shared = {
    orders: sharedList, state: signal<LoadState>('ready'), error: signal<string | null>(null), actionError: signal<string | null>(null),
    byId: (id: string) => sharedList().find((o) => o.id === id), load: rec('sharedLoad', undefined), setReceived: rec('setReceived', true),
  };
  const confirm = { confirm: (o: unknown) => (calls.push({ name: 'confirm', args: [o] }), Promise.resolve(true)), prompt: (o: unknown) => (calls.push({ name: 'prompt', args: [o] }), Promise.resolve('412.345')) };
  return { calls, own, shared, confirm };
}

let f: ReturnType<typeof fakes>;

async function mount<T>(cmp: Type<T>, inputs: Record<string, unknown> = {}): Promise<ComponentFixture<T>> {
  f = fakes();
  TestBed.configureTestingModule({
    imports: [cmp],
    providers: [
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: BetaService, useValue: { isEnabled: () => signal(true) } },
      { provide: WorkOrdersService, useValue: f.own },
      { provide: SharedWorkOrdersService, useValue: f.shared },
      { provide: ScConfirmService, useValue: f.confirm },
      { provide: WorkOrderPricesService, useValue: { load: () => Promise.resolve(), priceOf: (id: string) => ({ materialId: id, price: materialById(id)?.price ?? 0, source: 'reference', updatedAt: null, terminal: null }) } },
      { provide: FriendsService, useValue: { graph: signal({ friends: [{ user_id: 'u-kira', display_name: 'Kira', username: 'kira' }], incoming: [], outgoing: [] }), load: () => Promise.resolve() } },
      { provide: HqEinsatzService, useValue: { items: signal([{ id: 'e1', title: 'Aberdeen Run' }]) } },
    ],
  });
  const translate = TestBed.inject(TranslateService);
  translate.setTranslation('de', de);
  translate.use('de');
  return create(cmp, inputs);
}

async function create<T>(cmp: Type<T>, inputs: Record<string, unknown> = {}): Promise<ComponentFixture<T>> {
  const fx = TestBed.createComponent(cmp);
  for (const [k, v] of Object.entries(inputs)) fx.componentRef.setInput(k, v);
  fx.detectChanges();
  await settle();
  fx.detectChanges();
  return fx;
}

/** Lets the pending promises run (the pages keep an interval, so `whenStable` would never resolve). */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

const text = (fx: ComponentFixture<unknown>) => (fx.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
const q = <E extends Element = HTMLElement>(fx: ComponentFixture<unknown>, sel: string) => (fx.nativeElement as HTMLElement).querySelector<E>(sel);

describe('Crew-Auftraege routes', () => {
  it('marks Planen as the HQ page on every crew work order URL', () => {
    for (const url of ['/hq/mining', '/hq/mining/new', '/hq/mining/o1', '/hq/mining/o1/edit', '/hq/mining?x=1']) expect(hqPageOfUrl(url)).toBe('planen');
    expect(hqPageOfUrl('/hq/miningx')).toBeNull();
  });
});

describe('MiningOrdersComponent (list)', () => {
  it('reports the stop Planen to the HQ frame and reloads both lists', async () => {
    await mount(MiningOrdersComponent);
    expect(TestBed.inject(ShellChromeService).hqPage()).toBe('planen');
    expect(f.calls.map((c) => c.name)).toEqual(expect.arrayContaining(['load', 'sharedLoad']));
  });

  it('shows a loading state, then the translated error with a retry that reloads', async () => {
    const fx = await mount(MiningOrdersComponent);
    f.own.state.set('loading');
    fx.detectChanges();
    expect(q(fx, '[data-state="loading"]')).toBeTruthy();
    f.own.state.set('error');
    f.own.error.set('errors.network');
    fx.detectChanges();
    expect(q(fx, '[data-state="error"]')).toBeTruthy();
    expect(text(fx)).toContain(de.errors.network);
    f.calls.length = 0;
    q<HTMLButtonElement>(fx, '[data-state="error"] button')!.click();
    expect(f.calls.map((c) => c.name)).toEqual(['load']);
  });

  it('shows the empty state without demo orders, and the orders once they are there', async () => {
    const fx = await mount(MiningOrdersComponent);
    expect(q(fx, '[data-state="empty"]')).toBeTruthy();
    expect(text(fx)).not.toContain('Demo');
    f.own.orders.set([order()]);
    fx.detectChanges();
    const row = q<HTMLAnchorElement>(fx, '[data-list="own"] a');
    expect(row?.getAttribute('href')).toBe('/hq/mining/o1');
    expect(row?.textContent).toContain('Quantainium Aberdeen');
  });

  it('lists the orders shared with the reader in their own section, a negative payout in words', async () => {
    const fx = await mount(MiningOrdersComponent);
    expect(q(fx, '[data-section="shared"]')).toBeNull();
    f.shared.orders.set([sharedOrder()]);
    fx.detectChanges();
    const section = q(fx, '[data-section="shared"]')!;
    expect(section.textContent).toContain(de.mining.shared.title);
    expect(section.textContent).toContain('Du zahlst 1.000 aUEC ein');
    expect(q(fx, '[data-list="shared"] a')?.getAttribute('href')).toBe('/hq/mining/s1');
  });
});

describe('MiningOrderEditComponent (form)', () => {
  it('starts with the equal split, the shortfall rule "reimburse" and no Einsatz', async () => {
    const fx = await mount(MiningOrderEditComponent);
    const c = fx.componentInstance as unknown as { shareMode: () => string; shortfallRule: () => string; einsatzId: () => string | null };
    expect(c.shareMode()).toBe('equal');
    expect(c.shortfallRule()).toBe('reimburse');
    expect(c.einsatzId()).toBeNull();
    expect(q(fx, '[data-shortfall-explain]')?.textContent).toContain(de.mining.shortfall.explain.reimburse);
  });

  it('prefills fee and run time with the estimate, keeps a typed value and returns to the estimate on demand', async () => {
    const fx = await mount(MiningOrderEditComponent);
    const c = fx.componentInstance as unknown as {
      lines: { set: (v: unknown) => void }; methodId: () => string | null; fee: () => number; minutes: () => number; feeTyped: () => number | null;
    };
    c.lines.set([{ materialId: 'quantanium', qty: 40 }]);
    fx.detectChanges();
    const est = estimateRefinery({ kind: 'ship', lines: [{ materialId: 'quantanium', qty: 40 }], methodId: c.methodId() });
    expect(est.fee).toBeGreaterThan(0);
    const feeInput = q<HTMLInputElement>(fx, '#mo-fee')!;
    expect(Number(feeInput.value)).toBe(est.fee);
    expect(Number(q<HTMLInputElement>(fx, '#mo-min')!.value)).toBe(est.minutes);
    expect(q(fx, '[data-follows="fee"]')).toBeTruthy();

    feeInput.value = '1234';
    feeInput.dispatchEvent(new Event('input'));
    fx.detectChanges();
    c.lines.set([{ materialId: 'quantanium', qty: 80 }]);
    fx.detectChanges();
    expect(c.fee()).toBe(1234);
    const back = q<HTMLButtonElement>(fx, '[data-reset="fee"]')!;
    expect(back).toBeTruthy();
    back.click();
    fx.detectChanges();
    expect(c.feeTyped()).toBeNull();
    expect(c.fee()).toBe(estimateRefinery({ kind: 'ship', lines: [{ materialId: 'quantanium', qty: 80 }], methodId: c.methodId() }).fee);
  });

  it('switches the shortfall rule and the live payout table follows it', async () => {
    const fx = await mount(MiningOrderEditComponent);
    const c = fx.componentInstance as unknown as { expenses: { set: (v: unknown) => void }; lines: { set: (v: unknown) => void }; shortfallRule: { set: (v: string) => void } };
    c.lines.set([{ materialId: 'inert', qty: 1 }]);
    c.expenses.set([{ label: 'Fuel', amount: 9_000_000, claimantId: null }]);
    fx.detectChanges();
    expect(q(fx, '[data-shortfall-note]')?.textContent).toContain('anteilig erstattet');
    c.shortfallRule.set('split');
    fx.detectChanges();
    expect(q(fx, '[data-shortfall-explain]')?.textContent).toContain(de.mining.shortfall.explain.split);
    expect(q(fx, '[data-shortfall-note]')?.textContent).toContain('nach den Gewichten geteilt');
  });

  it('adds a friend from the friend graph and a guest by name, both with role and share', async () => {
    const fx = await mount(MiningOrderEditComponent);
    const c = fx.componentInstance as unknown as { pickedFriend: { set: (v: string) => void }; guestName: { set: (v: string) => void }; addFriend: () => void; addGuest: () => void; crew: () => WorkOrderCrewMember[] };
    c.pickedFriend.set('u-kira');
    c.addFriend();
    c.guestName.set('Tom');
    c.addGuest();
    fx.detectChanges();
    const crew = c.crew();
    expect(crew.map((m) => [m.name, m.userId, m.role])).toEqual([['', null, 'pilot'], ['Kira', 'u-kira', 'turret'], ['Tom', null, 'turret']]);
    expect(q(fx, '[data-member="guest"]')?.textContent).toContain(de.mining.crew.guest);
  });
});

describe('MiningPayoutTableComponent', () => {
  it('shows a negative payout under the rule "split" in words and in the warning tone, the owner as carrying', async () => {
    f = fakes();
    TestBed.configureTestingModule({ imports: [MiningPayoutTableComponent], providers: [provideTranslateService({ fallbackLang: 'de' })] });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('de', de);
    t.use('de');
    const o = order({
      crew: [member('me'), member('Kira')], saleEstimate: 1_000, shortfallRule: 'split',
      expenses: [{ label: 'Fuel', amount: 5_000, claimantId: null }],
    });
    const fx = await create(MiningPayoutTableComponent, { order: o });
    const owes = [...(fx.nativeElement as HTMLElement).querySelectorAll('[data-owes]')].map((e) => e.textContent?.replace(/\s+/g, ' ').trim());
    expect(owes).toEqual(['zahlt 2.000 aUEC ein']);
    expect(text(fx)).not.toMatch(/−2\.000|-2\.000/);
    fx.componentRef.setInput('order', { ...o, shortfallRule: 'reimburse' });
    fx.detectChanges();
    expect((fx.nativeElement as HTMLElement).querySelectorAll('[data-owes]').length).toBe(0);
  });
});

describe('MiningOrderComponent (detail)', () => {
  it('shares with a friend of the crew by a tick, shows guests as excluded and asks before deleting', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'o1' });
    f.own.orders.set([order()]);
    fx.detectChanges();
    const share = q(fx, '[data-section="share"]')!;
    expect(share.querySelector('[data-guest]')?.textContent).toContain(de.mining.share.guest);
    share.querySelector<HTMLInputElement>('[data-friend="u-kira"] input')!.click();
    await settle();
    expect(f.calls.find((c) => c.name === 'share')?.args).toEqual(['o1', ['u-kira']]);

    q<HTMLButtonElement>(fx, '[data-action="delete"]')!.click();
    await settle();
    expect((f.calls.find((c) => c.name === 'confirm')?.args[0] as { tone: string }).tone).toBe('danger');
    expect(f.calls.find((c) => c.name === 'remove')?.args).toEqual(['o1']);
  });

  it('records the sale through the prompt with the estimate prefilled', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'o1' });
    f.own.orders.set([order({ status: 'ready' })]);
    fx.detectChanges();
    q<HTMLButtonElement>(fx, '[data-action="advance"]')!.click();
    await settle();
    expect((f.calls.find((c) => c.name === 'prompt')?.args[0] as { initialValue: string }).initialValue).toBe('300000');
    expect(f.calls.find((c) => c.name === 'markSold')?.args).toEqual(['o1', 412345]);
  });

  it('shows a shared order read-only with only the reader\'s own share and a received toggle once sold', async () => {
    const fx = await mount(MiningOrderComponent, { id: 's1' });
    f.shared.orders.set([sharedOrder()]);
    fx.detectChanges();
    const mine = q(fx, '[data-section="my-share"]')!;
    expect(mine.textContent).toContain('Du zahlst 1.000 aUEC ein');
    expect(mine.textContent).toContain(de.mining.role.turret);
    expect(q(fx, 'sc-mining-payout-table')).toBeNull();
    expect(q(fx, '[data-section="share"]')).toBeNull();
    expect(q(fx, '[data-action="delete"]')).toBeNull();
    q<HTMLButtonElement>(fx, '[data-action="received"]')!.click();
    expect(f.calls.find((c) => c.name === 'setReceived')?.args).toEqual(['s1', true]);
  });

  it('says "not found" once both lists answered without the id', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'nope' });
    expect(q(fx, '[data-state="missing"]')).toBeTruthy();
  });
});
