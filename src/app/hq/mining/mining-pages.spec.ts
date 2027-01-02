import { Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { BetaService } from '../../core/beta.service';
import { LocaleService } from '../../core/locale/locale.service';
import { useViewport } from '../../testing/viewport';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ShellChromeService } from '../../shell/fusion-bar/shell-chrome.service';
import { FriendsService } from '../../social/friends.service';
import { HqEinsatzService } from '../data/hq-einsatz.service';
import { hqPageOfUrl } from '../hq-routes';
import { estimateRefinery } from './data/work-order-payout';
import { MaterialPrice, WorkOrderPricesService } from './data/work-order-prices.service';
import { materialById } from './data/work-order-reference';
import { LoadState, SharedWorkOrder, WorkOrder, WorkOrderCrewMember, WorkOrderShare } from './data/work-order.types';
import { SharedWorkOrdersService } from './data/shared-work-orders.service';
import { WORK_ORDER_ERRORS, WorkOrdersService } from './data/work-orders.service';
import { MiningOrderEditComponent } from './mining-order-edit.component';
import { MiningOrderComponent, parseSaleAmount } from './mining-order.component';
import { MiningOrdersComponent } from './mining-orders.component';
import { MiningPayoutTableComponent } from './mining-payout-table.component';
import { providePatchDates } from '../../testing/patch-dates';

const member = (id: string, over: Partial<WorkOrderCrewMember> = {}): WorkOrderCrewMember => ({
  id, name: id === 'me' ? '' : id, userId: null, isOwner: id === 'me', role: 'miner', shares: 1, paid: false, payout: 0, ...over,
});

const order = (over: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 'o1', kind: 'ship', name: 'Quantainium Aberdeen', status: 'refining', einsatzId: null,
  crew: [member('me'), member('Kira', { userId: 'u-kira' }), member('Gast Tom')],
  lines: [{ materialId: 'quantanium', qty: 32 }], expenses: [], refineryId: null, methodId: null,
  refineStartedAt: new Date().toISOString(), refineMinutes: 60, refineFee: 0, refineFeeTyped: false, refineMinutesTyped: false, shareMode: 'equal', shortfallRule: 'reimburse',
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
  const live = signal<ReadonlyMap<string, MaterialPrice>>(new Map());
  const prices = {
    state: signal<LoadState>('ready'), live, load: () => Promise.resolve(),
    priceOf: (id: string): MaterialPrice => live().get(id) ?? { materialId: id, price: materialById(id)?.price ?? 0, source: 'reference', updatedAt: null, terminal: null },
  };
  const einsatz = { items: signal([{ id: 'e1', title: 'Aberdeen Run' }]), ready: signal(true), syncError: signal<string | null>(null) };
  return { calls, own, shared, confirm, prices, einsatz };
}

let f: ReturnType<typeof fakes>;

/** `arrange` runs on the fakes before the component is created (what the page finds when it opens). */
async function mount<T>(cmp: Type<T>, inputs: Record<string, unknown> = {}, arrange?: (fk: ReturnType<typeof fakes>) => void): Promise<ComponentFixture<T>> {
  f = fakes();
  arrange?.(f);
  TestBed.configureTestingModule({
    imports: [cmp],
    providers: [
      providePatchDates(),
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: BetaService, useValue: { isEnabled: () => signal(true) } },
      { provide: WorkOrdersService, useValue: f.own },
      { provide: SharedWorkOrdersService, useValue: f.shared },
      { provide: ScConfirmService, useValue: f.confirm },
      { provide: WorkOrderPricesService, useValue: f.prices },
      { provide: FriendsService, useValue: { graph: signal({ friends: [{ user_id: 'u-kira', display_name: 'Kira', username: 'kira' }], incoming: [], outgoing: [] }), load: () => Promise.resolve() } },
      { provide: HqEinsatzService, useValue: f.einsatz },
    ],
  });
  const translate = TestBed.inject(TranslateService);
  translate.setTranslation('de', de);
  translate.use('de');
  pinGermanNumbers();
  return create(cmp, inputs);
}

/** Numbers follow the browser locale when no region is stored: CI's headless Chromium reads en-US ("1,000"), so pin de-DE. */
function pinGermanNumbers(): void {
  TestBed.inject(LocaleService).setBrowserSignals({ languages: ['de-DE'] });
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

  it('F4: a salvage order has the refinery block behind a switch; off it works as before, on it saves a refining order', async () => {
    const fx = await mount(MiningOrderEditComponent);
    const c = fx.componentInstance as unknown as {
      setKind: (k: string) => void; lines: { set: (v: unknown) => void }; setSalvageRefines: (on: boolean) => void; save: () => Promise<void>;
      draft: () => WorkOrder; refineryId: () => string | null;
    };
    // ship: the block is always there, without a switch
    expect(q(fx, '#mo-fee')).toBeTruthy();
    expect(q(fx, '[data-field="refine-step"]')).toBeNull();
    c.setKind('roc');
    fx.detectChanges();
    expect(q(fx, '#mo-ref')).toBeNull();

    c.setKind('salvage');
    c.lines.set([{ materialId: 'cm-rubble', qty: 40 }, { materialId: 'rmc', qty: 10 }]);
    fx.detectChanges();
    // off: the switch and its hint, no fields; the order is the old salvage order and raw salvage counts 0
    expect(q(fx, '[data-field="refine-step"]')).toBeTruthy();
    expect(q(fx, '[data-refine-step-hint]')?.textContent).toContain(de.mining.edit.refineStep.hint.off);
    expect(q(fx, '#mo-fee')).toBeNull();
    expect(q(fx, '[data-raw-unsold]')?.textContent).toContain(de.mining.edit.rawNeedsRefinery);
    expect(c.draft()).toMatchObject({ kind: 'salvage', status: 'collected', refineryId: null, methodId: null, refineFee: 0, refineMinutes: 0, refineStartedAt: null });
    expect(c.draft().saleEstimate).toBe(10 * materialById('rmc')!.price);

    // on: station (Levski, the one with a bonus), method, fee and run time, prefilled from the refined raw amount
    q<HTMLButtonElement>(fx, '[data-field="refine-step"] button:last-of-type')!.click();
    fx.detectChanges();
    expect(q(fx, '[data-refine-step-hint]')?.textContent).toContain(de.mining.edit.refineStep.hint.on);
    expect(q(fx, '[data-raw-unsold]')).toBeNull();
    expect(c.refineryId()).toBe('nyx-levski');
    const d = c.draft();
    const est = estimateRefinery({ kind: 'salvage', lines: [{ materialId: 'cm-rubble', qty: 40 }], methodId: d.methodId });
    expect(est.fee).toBeGreaterThan(0);
    expect(Number(q<HTMLInputElement>(fx, '#mo-fee')!.value)).toBe(est.fee);
    expect(Number(q<HTMLInputElement>(fx, '#mo-min')!.value)).toBe(est.minutes);
    expect(d).toMatchObject({ kind: 'salvage', status: 'refining', refineryId: 'nyx-levski', refineFee: est.fee, refineMinutes: est.minutes, refineFeeTyped: false });
    expect(d.saleEstimate).toBeGreaterThan(10 * materialById('rmc')!.price);
    await c.save();
    const sent = f.calls.find((x) => x.name === 'create')!.args[0] as WorkOrder;
    expect(sent.status).toBe('refining');
    expect(sent.refineStartedAt).toBeTruthy();

    // on with nothing a refinery takes (RMC only): the form says so and does not save an empty refinery job
    c.lines.set([{ materialId: 'rmc', qty: 10 }]);
    fx.detectChanges();
    expect(q(fx, '[data-refine-step-empty]')?.textContent).toContain(de.mining.edit.refineStep.empty);
    expect(q<HTMLButtonElement>(fx, 'button[type="submit"]')!.disabled).toBe(true);
    const before = f.calls.length;
    await c.save();
    expect(f.calls.length).toBe(before);

    // and off again
    c.setSalvageRefines(false);
    fx.detectChanges();
    expect(q(fx, '#mo-fee')).toBeNull();
    expect(q(fx, '[data-refine-step-empty]')).toBeNull();
    expect(c.draft().status).toBe('collected');
  });

  it('F4: editing a salvage order keeps its step; switching it on for a collected order starts the job', async () => {
    const stored = order({ id: 's1', kind: 'salvage', status: 'ready', refineryId: 'nyx-levski', methodId: 'ferron', lines: [{ materialId: 'cm-salvage', qty: 20 }], refineFee: 4321, refineFeeTyped: true, refineStartedAt: '2026-11-30T09:00:00Z' });
    const fx = await mount(MiningOrderEditComponent, { id: 's1' }, (fk) => fk.own.orders.set([stored]));
    const c = fx.componentInstance as unknown as { draft: () => WorkOrder; salvageRefines: () => boolean };
    expect(c.salvageRefines()).toBe(true);
    expect(c.draft()).toMatchObject({ status: 'ready', methodId: 'ferron', refineFee: 4321, refineFeeTyped: true, refineStartedAt: '2026-11-30T09:00:00Z' });

    TestBed.resetTestingModule();
    const raw = order({ id: 's2', kind: 'salvage', status: 'collected', refineryId: null, methodId: null, refineStartedAt: null, refineMinutes: 0, lines: [{ materialId: 'cm-salvage', qty: 20 }] });
    const fx2 = await mount(MiningOrderEditComponent, { id: 's2' }, (fk) => fk.own.orders.set([raw]));
    const c2 = fx2.componentInstance as unknown as { draft: () => WorkOrder; salvageRefines: () => boolean; setSalvageRefines: (on: boolean) => void; save: () => Promise<void> };
    expect(c2.salvageRefines()).toBe(false);
    expect(q(fx2, '#mo-fee')).toBeNull();
    c2.setSalvageRefines(true);
    fx2.detectChanges();
    expect(c2.draft().status).toBe('refining');
    await c2.save();
    const patch = f.calls.find((x) => x.name === 'update')!.args[1] as WorkOrder;
    expect(patch.status).toBe('refining');
    expect(patch.refineStartedAt).toBeTruthy();
  });

  it('F1: without own samples the fields say "rough guide"; with two typed orders of the method they say so and prefill the median', async () => {
    const past = (id: string, fee: number, minutes: number, over: Partial<WorkOrder> = {}) =>
      order({ id, status: 'paid', soldFor: 1, methodId: 'dinyx', lines: [{ materialId: 'gold', qty: 10 }], refineFee: fee, refineMinutes: minutes, refineFeeTyped: true, refineMinutesTyped: true, createdAt: new Date(Date.now() - 86_400_000).toISOString(), ...over });
    const fx = await mount(MiningOrderEditComponent);
    const c = fx.componentInstance as unknown as { lines: { set: (v: unknown) => void }; methodId: { set: (v: string) => void }; fee: () => number; minutes: () => number; draft: () => WorkOrder };
    c.methodId.set('dinyx');
    c.lines.set([{ materialId: 'quantanium', qty: 40 }]);
    fx.detectChanges();
    const rough = estimateRefinery({ kind: 'ship', lines: [{ materialId: 'quantanium', qty: 40 }], methodId: 'dinyx' });
    expect(q(fx, '[data-follows="fee"]')?.textContent).toContain(de.mining.edit.followsEstimate);
    expect(q(fx, '[data-follows="fee"]')?.getAttribute('data-samples')).toBe('0');
    expect(text(fx)).toContain(de.miningData.source.methodFees);

    // one typed order and one that followed the estimate: still the rough guide
    f.own.orders.set([past('p1', 500, 20), past('p2', 99999, 999, { refineFeeTyped: false, refineMinutesTyped: false })]);
    fx.detectChanges();
    expect(c.fee()).toBe(rough.fee);
    expect(q(fx, '[data-follows="fee"]')?.textContent).toContain(de.mining.edit.followsEstimate);

    // a second typed order: 50 and 70 per SCU -> 60 x 40 SCU; 2 and 4 min per SCU -> 3 x 40
    f.own.orders.set([past('p1', 500, 20), past('p3', 700, 40)]);
    fx.detectChanges();
    expect(c.fee()).toBe(2400);
    expect(c.minutes()).toBe(120);
    expect(Number(q<HTMLInputElement>(fx, '#mo-fee')!.value)).toBe(2400);
    expect(q(fx, '[data-follows="fee"]')?.textContent).toContain('aus deinen letzten 2 Aufträgen mit dieser Methode');
    expect(q(fx, '[data-follows="minutes"]')?.textContent).toContain('aus deinen letzten 2 Aufträgen mit dieser Methode');
    expect(text(fx)).not.toContain(de.mining.edit.followsEstimate);
    expect(text(fx)).not.toContain(de.miningData.source.methodFees);
    // a value that follows the learned estimate is not "typed"
    expect(c.draft()).toMatchObject({ refineFee: 2400, refineFeeTyped: false, refineMinutesTyped: false });

    // typing marks the field; "use the estimate" names the own orders and takes the mark back
    const feeInput = q<HTMLInputElement>(fx, '#mo-fee')!;
    feeInput.value = '3333';
    feeInput.dispatchEvent(new Event('input'));
    fx.detectChanges();
    expect(c.draft()).toMatchObject({ refineFee: 3333, refineFeeTyped: true, refineMinutesTyped: false });
    const back = q<HTMLButtonElement>(fx, '[data-reset="fee"]')!;
    expect(back.textContent).toContain('Aus deinen letzten 2 Aufträgen mit dieser Methode übernehmen: 2.400 aUEC');
    back.click();
    fx.detectChanges();
    expect(c.draft()).toMatchObject({ refineFee: 2400, refineFeeTyped: false });

    // another method has no samples: the rough guide again
    c.methodId.set('ferron');
    fx.detectChanges();
    expect(q(fx, '[data-follows="fee"]')?.textContent).toContain(de.mining.edit.followsEstimate);
  });

  it('F1: an edit never learns from the order it edits, and keeps a stored value that only followed an older estimate without marking it typed', async () => {
    const mk = (id: string, fee: number, over: Partial<WorkOrder> = {}) =>
      order({ id, methodId: 'dinyx', lines: [{ materialId: 'gold', qty: 10 }], refineFee: fee, refineMinutes: 30, refineFeeTyped: true, refineMinutesTyped: true, createdAt: new Date(Date.now() - 86_400_000).toISOString(), ...over });
    // the edited order followed the old rough guide (600); two others were typed since (50 and 70 per SCU)
    const edited = mk('e', 600, { refineFeeTyped: false, refineMinutesTyped: false });
    const fx = await mount(MiningOrderEditComponent, { id: 'e' }, (fk) => fk.own.orders.set([edited, mk('a', 500), mk('b', 700)]));
    const c = fx.componentInstance as unknown as { fee: () => number; estimate: () => { fee: number; feeSamples: number }; draft: () => WorkOrder };
    expect(c.estimate()).toMatchObject({ fee: 600, feeSamples: 2 });
    // equal to the learned estimate here by construction: follows it, not typed
    expect(c.draft().refineFeeTyped).toBe(false);

    TestBed.resetTestingModule();
    const kept = mk('e', 610, { refineFeeTyped: false, refineMinutesTyped: false });
    const fx2 = await mount(MiningOrderEditComponent, { id: 'e' }, (fk) => fk.own.orders.set([kept, mk('a', 500), mk('b', 700)]));
    const c2 = fx2.componentInstance as unknown as { fee: () => number; draft: () => WorkOrder };
    expect(c2.fee()).toBe(610);
    expect(c2.draft()).toMatchObject({ refineFee: 610, refineFeeTyped: false });
    expect(q(fx2, '[data-reset="fee"]')).toBeTruthy();

    // the edited order's own typed value is not one of its samples: with one other order the rough guide stays
    TestBed.resetTestingModule();
    const own = mk('e', 9000);
    const fx3 = await mount(MiningOrderEditComponent, { id: 'e' }, (fk) => fk.own.orders.set([own, mk('a', 500)]));
    const c3 = fx3.componentInstance as unknown as { estimate: () => { feeSamples: number }; draft: () => WorkOrder };
    expect(c3.estimate().feeSamples).toBe(0);
    expect(c3.draft()).toMatchObject({ refineFee: 9000, refineFeeTyped: true });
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

  interface FormApi {
    name: { (): string; set: (v: string) => void };
    crew: { (): readonly WorkOrderCrewMember[]; update: (fn: (c: readonly WorkOrderCrewMember[]) => readonly WorkOrderCrewMember[]) => void };
    einsatzId: () => string | null;
    save: () => Promise<void>;
  }
  const form = (fx: ComponentFixture<unknown>) => fx.componentInstance as unknown as FormApi;
  const updates = () => f.calls.filter((c) => c.name === 'update').map((c) => c.args as [string, WorkOrder, string | undefined]);

  it('D1: a refused stale save refills the form from the reloaded order, so the next save sends only what is shown', async () => {
    const stored = order({ einsatzId: 'e1' });
    const reloaded = order({ einsatzId: 'e1', name: 'Changed elsewhere', updatedAt: '2026-11-30T12:00:00Z', crew: [...stored.crew, member('Neu dazu')] });
    const fx = await mount(MiningOrderEditComponent, { id: 'o1' }, (fk) => {
      fk.own.orders.set([stored]);
      let n = 0;
      // The first save is refused as stale (the service reloaded the list first), the second one goes through.
      fk.own.update = (...args: unknown[]) => {
        fk.calls.push({ name: 'update', args });
        if (n++ > 0) return Promise.resolve(true);
        fk.own.orders.set([reloaded]);
        fk.own.saveError.set(WORK_ORDER_ERRORS.stale);
        return Promise.resolve(false);
      };
    });
    const c = form(fx);
    // The stale edit: another name and one member fewer than this tab loaded.
    c.name.set('My stale edit');
    c.crew.update((crew) => crew.filter((m) => m.id !== 'Gast Tom'));
    fx.detectChanges();
    await c.save();
    await settle();
    fx.detectChanges();

    expect(updates()[0][2]).toBe(stored.updatedAt);
    expect(c.name()).toBe('Changed elsewhere');
    expect(c.crew().map((m) => m.id)).toEqual(['me', 'Kira', 'Gast Tom', 'Neu dazu']);
    expect(q<HTMLInputElement>(fx, 'input[type="text"]')!.value).toBe('Changed elsewhere');
    expect(q(fx, '.err')?.textContent).toContain(de.errors.workOrder.stale);
    expect(de.errors.workOrder.stale).toContain('nicht gespeichert');

    await c.save();
    const [, sent, base] = updates()[1];
    expect(base).toBe(reloaded.updatedAt);
    expect(sent.name).toBe('Changed elsewhere');
    expect(sent.crew.map((m) => m.id)).toEqual(['me', 'Kira', 'Gast Tom', 'Neu dazu']);
  });

  it('D1: an order that is gone after the refused save sends the reader to the list with the notice', async () => {
    const fx = await mount(MiningOrderEditComponent, { id: 'o1' }, (fk) => {
      fk.own.orders.set([order()]);
      fk.own.update = (...args: unknown[]) => {
        fk.calls.push({ name: 'update', args });
        fk.own.orders.set([]);
        fk.own.saveError.set(WORK_ORDER_ERRORS.notFound);
        return Promise.resolve(false);
      };
    });
    await form(fx).save();
    await settle();
    expect(f.own.saveError()).toBe(WORK_ORDER_ERRORS.gone);
    expect(TestBed.inject(Router).url).toBe('/hq/mining');

    const list = await create(MiningOrdersComponent);
    expect(q(list, '[data-notice="gone"]')?.textContent).toContain(de.errors.workOrder.gone);
    list.destroy();
    expect(f.own.saveError()).toBeNull();
  });

  it('D3: while the Einsaetze load the field is locked and a save keeps the stored link', async () => {
    const fx = await mount(MiningOrderEditComponent, { id: 'o1' }, (fk) => {
      fk.einsatz.ready.set(false);
      fk.einsatz.items.set([]);
      fk.own.orders.set([order({ einsatzId: 'e-far' })]);
    });
    const field = q(fx, '[data-field="einsatz"]')!;
    expect(field.getAttribute('aria-busy')).toBe('true');
    expect(field.querySelector('button')?.disabled).toBe(true);
    expect(field.textContent).toContain(de.mining.edit.einsatzLoading);
    expect(field.textContent).not.toContain(de.mining.edit.einsatzNone);
    await form(fx).save();
    expect(updates()[0][1].einsatzId).toBe('e-far');
  });

  it('D3: a linked Einsatz that is not in the list keeps an entry of its own and stays selected', async () => {
    const fx = await mount(MiningOrderEditComponent, { id: 'o1' }, (fk) => fk.own.orders.set([order({ einsatzId: 'e-far' })]));
    const field = q(fx, '[data-field="einsatz"]')!;
    expect(field.getAttribute('aria-busy')).toBeNull();
    expect(field.textContent).toContain(de.mining.edit.einsatzLinked);
    expect(form(fx).einsatzId()).toBe('e-far');
    await form(fx).save();
    expect(updates()[0][1].einsatzId).toBe('e-far');
  });

  it('D5: while the live prices load, a line reads "loading" and the form says the estimate uses the list', async () => {
    const fx = await mount(MiningOrderEditComponent, {}, (fk) => fk.prices.state.set('loading'));
    expect(q(fx, '.src')?.getAttribute('data-price')).toBe('loading');
    expect(q(fx, '.src')?.textContent).toContain(de.mining.price.loading);
    expect(q(fx, '[data-price-note]')?.textContent).toContain('Preisen aus der Liste');
    f.prices.state.set('ready');
    fx.detectChanges();
    expect(q(fx, '.src')?.textContent).toContain(de.mining.price.reference);
    expect(q(fx, '[data-price-note]')).toBeNull();
  });
});

// The run loads the global sheet (src/styles.scss), so the bar is docked exactly as in the app.
for (const width of [320, 390, 430]) {
  describe(`MiningOrderEditComponent action bar on a ${width}px phone (D2)`, () => {
    useViewport(width, 844);
    const check = (fx: ComponentFixture<unknown>) => {
      const bar = q(fx, '.actions')!;
      const actions = [...bar.querySelectorAll<HTMLElement>('[scAction]')];
      expect(actions.length).toBe(2);
      expect(bar.querySelectorAll('.sc-action--primary').length).toBe(1);
      const view = document.documentElement.clientWidth;
      for (const el of [bar, ...actions]) {
        const r = el.getBoundingClientRect();
        expect(r.width).toBeGreaterThan(0);
        expect(r.left).toBeGreaterThanOrEqual(0);
        expect(r.right).toBeLessThanOrEqual(view);
        // Nothing of an action lies outside the bar either (a label that ran out would be clipped by the page).
        expect(r.left).toBeGreaterThanOrEqual(bar.getBoundingClientRect().left - 0.5);
        expect(r.right).toBeLessThanOrEqual(bar.getBoundingClientRect().right + 0.5);
        expect(parseFloat(getComputedStyle(el).fontSize)).toBeGreaterThanOrEqual(13);
      }
      // The launcher's lane at the end of the row stays free.
      const lane = parseFloat(getComputedStyle(bar).marginInlineEnd);
      expect(getComputedStyle(bar).position).toBe('sticky');
      expect(lane).toBeGreaterThan(0);
      expect(view - bar.getBoundingClientRect().right).toBeGreaterThanOrEqual(lane - 0.5);
    };

    it('keeps both actions of the new form inside the viewport', async () => {
      check(await mount(MiningOrderEditComponent));
    });

    it('keeps both actions of the edit form inside the viewport', async () => {
      check(await mount(MiningOrderEditComponent, { id: 'o1' }, (fk) => fk.own.orders.set([order()])));
    });
  });
}

describe('MiningPayoutTableComponent', () => {
  it('shows a negative payout under the rule "split" in words and in the warning tone, the owner as carrying', async () => {
    f = fakes();
    TestBed.configureTestingModule({ imports: [MiningPayoutTableComponent], providers: [provideTranslateService({ fallbackLang: 'de' })] });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('de', de);
    t.use('de');
    pinGermanNumbers();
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

  it('asks again with a hint when the sale is not a whole number, and records nothing on cancel', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'o1' });
    f.own.orders.set([order({ status: 'ready' })]);
    fx.detectChanges();
    const answers = ['12k', null];
    f.confirm.prompt = (o: unknown) => (f.calls.push({ name: 'prompt', args: [o] }), Promise.resolve(answers.shift() as string));
    q<HTMLButtonElement>(fx, '[data-action="advance"]')!.click();
    await settle();
    const prompts = f.calls.filter((c) => c.name === 'prompt').map((c) => c.args[0] as { messageKey: string; initialValue: string });
    expect(prompts.map((p) => p.messageKey)).toEqual(['mining.detail.soldBody', 'mining.detail.soldInvalid']);
    expect(prompts[1].initialValue).toBe('12k');
    expect(f.calls.some((c) => c.name === 'markSold')).toBe(false);
  });

  it('a sold order can correct its sale amount, prefilled with the recorded one', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'o1' });
    f.own.orders.set([order({ status: 'sold', soldFor: 250_000, soldAt: '2026-11-30T12:00:00Z' })]);
    fx.detectChanges();
    q<HTMLButtonElement>(fx, '[data-action="edit-sale"]')!.click();
    await settle();
    expect((f.calls.find((c) => c.name === 'prompt')?.args[0] as { initialValue: string }).initialValue).toBe('250000');
    expect(f.calls.find((c) => c.name === 'update')?.args).toEqual(['o1', { soldFor: 412345 }]);
  });

  it('links the Einsatz as a router link, not a page load', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'o1' });
    f.own.orders.set([order({ einsatzId: 'e1' })]);
    fx.detectChanges();
    const a = q<HTMLAnchorElement>(fx, 'a.ref-link[href="/hq/plan?einsatz=e1"]');
    expect(a?.textContent).toContain('Aberdeen Run');
  });
});

describe('parseSaleAmount', () => {
  it('reads grouped whole numbers in any common notation', () => {
    expect(parseSaleAmount('12.000.000')).toBe(12_000_000);
    expect(parseSaleAmount('12,000,000')).toBe(12_000_000);
    expect(parseSaleAmount(" 1 250 000 ")).toBe(1_250_000);
    expect(parseSaleAmount("1'000")).toBe(1_000);
    expect(parseSaleAmount('0')).toBe(0);
  });

  it('refuses text, signs and empty input', () => {
    for (const raw of ['', '   ', '12k', '-5', 'abc', 'k12']) expect(parseSaleAmount(raw)).toBeNull();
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

  it('D7: a shortfall order counts members who pay in as paying in, never as waiting for a payout', async () => {
    const short = order({
      status: 'sold', soldFor: 1_000, shortfallRule: 'split', crew: [member('me'), member('Kira', { userId: 'u-kira' }), member('Gast Tom')],
      expenses: [{ label: 'Fuel', amount: 7_000, claimantId: null }],
    });
    const fx = await mount(MiningOrderComponent, { id: 'o1' }, (fk) => fk.own.orders.set([short]));
    expect(q(fx, '[data-open="out"]')).toBeNull();
    expect(q(fx, '[data-open="in"]')?.textContent).toContain('Einzahlung von 2 aus der Crew');
    expect(text(fx)).not.toContain('warten auf ihre Auszahlung');
    const tick = q(fx, '[data-member="Kira"] .tick')!;
    expect(tick.getAttribute('data-tick')).toBe('in');
    expect(tick.textContent).toContain(de.mining.payout.paidIn);
    expect(tick.textContent).toContain('Kira als eingezahlt markieren');

    // A covered sale: both members get money, so both wait for their payout.
    f.own.orders.set([{ ...short, soldFor: 100_000 }]);
    fx.detectChanges();
    expect(q(fx, '[data-open="in"]')).toBeNull();
    expect(q(fx, '[data-open="out"]')?.textContent).toContain('2 aus der Crew warten');
    expect(q(fx, '[data-member="Kira"] .tick')?.getAttribute('data-tick')).toBe('out');
  });

  it('D4/D5: a value names its live price with the age, the list note only stands where a list price is used', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'o1' }, (fk) => {
      fk.own.orders.set([order()]);
      fk.prices.state.set('loading');
    });
    expect(q(fx, '[data-price]')?.getAttribute('data-price')).toBe('loading');
    expect(q(fx, '[data-price]')?.textContent).toContain(de.mining.price.loading);
    expect(q(fx, 'sc-mining-ref-note')).toBeNull();

    f.prices.state.set('ready');
    fx.detectChanges();
    expect(q(fx, '[data-price]')?.textContent).toContain(de.mining.price.reference);
    expect(q(fx, 'sc-mining-ref-note')).toBeTruthy();

    f.prices.live.set(new Map([['quantanium', { materialId: 'quantanium', price: 90_000, source: 'live', updatedAt: new Date(Date.now() - 12.5 * 60_000).toISOString(), terminal: 'TDD' }]]));
    fx.detectChanges();
    expect(q(fx, '[data-price]')?.getAttribute('data-price')).toBe('live');
    expect(q(fx, '[data-price]')?.textContent).toContain('vor 12 Min.');
    expect(q(fx, 'sc-mining-ref-note')).toBeNull();
  });

  it('F4: the page of a refining salvage order shows the refinery block, the timer, the mining steps and the refined amount per line', async () => {
    const o = order({ id: 's1', kind: 'salvage', name: 'Wrack Yela', status: 'refining', refineryId: 'nyx-levski', methodId: 'dinyx', refineFee: 5000, lines: [{ materialId: 'cm-rubble', qty: 100 }, { materialId: 'rmc', qty: 10 }] });
    const fx = await mount(MiningOrderComponent, { id: 's1' }, (fk) => fk.own.orders.set([o]));
    expect(q(fx, '#od-ref')).toBeTruthy();
    expect(text(fx)).toContain('Levski');
    expect(text(fx)).toContain('Dinyx Solventation');
    expect(q(fx, '[role="timer"]')).toBeTruthy();
    expect(text(fx)).toContain(de.mining.status.refining);
    expect(text(fx)).not.toContain(de.mining.status.collected);
    // 100 x 0.85 x 1.09 = 92.65 -> 93 SCU of Construction Materials; RMC is not refined
    expect(text(fx)).toContain('93 SCU');
    // the line that passes through keeps its amount in that column (on a phone the raw column is hidden)
    expect(q(fx, 'td[data-passes]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('10 SCU');
    expect(q(fx, '[data-raw-unsold]')).toBeNull();
    expect(q(fx, '[data-action="advance"]')).toBeTruthy();

    TestBed.resetTestingModule();
    const raw = order({ id: 's2', kind: 'salvage', status: 'collected', refineryId: null, methodId: null, refineStartedAt: null, lines: [{ materialId: 'rmc', qty: 10 }, { materialId: 'cm-rubble', qty: 40 }] });
    const fx2 = await mount(MiningOrderComponent, { id: 's2' }, (fk) => fk.own.orders.set([raw]));
    expect(q(fx2, '#od-ref')).toBeNull();
    expect(q(fx2, '[role="timer"]')).toBeNull();
    expect(text(fx2)).toContain(de.mining.status.collected);
    // raw structural salvage without the step counts 0, and the page says why (not only the form)
    expect(q(fx2, '[data-raw-unsold]')?.textContent).toContain(de.mining.edit.rawNeedsRefinery);
  });

  it('says "not found" once both lists answered without the id', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'nope' });
    expect(q(fx, '[data-state="missing"]')).toBeTruthy();
  });
});
