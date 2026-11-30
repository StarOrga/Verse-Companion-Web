import { Type, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { BetaService } from '../../core/beta.service';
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

    f.prices.live.set(new Map([['quantanium', { materialId: 'quantanium', price: 90_000, source: 'live', updatedAt: new Date(Date.now() - 12 * 60_000).toISOString(), terminal: 'TDD' }]]));
    fx.detectChanges();
    expect(q(fx, '[data-price]')?.getAttribute('data-price')).toBe('live');
    expect(q(fx, '[data-price]')?.textContent).toContain('Live-Preis, vor 12 Min.');
    expect(q(fx, 'sc-mining-ref-note')).toBeNull();
  });

  it('says "not found" once both lists answered without the id', async () => {
    const fx = await mount(MiningOrderComponent, { id: 'nope' });
    expect(q(fx, '[data-state="missing"]')).toBeTruthy();
  });
});
