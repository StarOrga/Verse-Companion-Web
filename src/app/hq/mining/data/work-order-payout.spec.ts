import { FEE_PER_SCU, MINUTES_PER_SCU, REFINERIES, REFINING_METHODS, ROLE_WEIGHTS, YIELD_FACTOR, materialById, materialsOf, refineryById, usesRefinery } from './work-order-reference';
import {
  ESTIMATE_MAX_AGE_DAYS,
  ESTIMATE_MAX_SAMPLES,
  estimateRefinery,
  estimateSale,
  formatDuration,
  lineRefines,
  lineValue,
  nextStatus,
  payoutTable,
  refineRemainingMs,
  refinedAmount,
  refinedScu,
  statusFlow,
  whole,
} from './work-order-payout';
import { CrewRole, MAX_AUEC, ShareMode, ShortfallRule, WorkOrder, WorkOrderCrewMember, WorkOrderExpense } from './work-order.types';

function member(id: string, role: CrewRole, extra: Partial<WorkOrderCrewMember> = {}): WorkOrderCrewMember {
  return { id, name: id, userId: null, isOwner: false, role, shares: 1, paid: false, payout: 0, ...extra };
}
const OWNER = member('owner', 'pilot', { isOwner: true, name: '' });
const NOVA = member('nova', 'turret');
const BRASKO = member('brasko', 'scout');
const CREW = [OWNER, NOVA, BRASKO];

function order(extra: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id: 'o1', kind: 'salvage', name: 'Test', status: 'sold', einsatzId: null, crew: CREW, lines: [], expenses: [],
    refineryId: null, methodId: null, refineStartedAt: null, refineMinutes: 0, refineFee: 0, refineFeeTyped: false, refineMinutesTyped: false, shareMode: 'equal',
    shortfallRule: 'reimburse', saleEstimate: 0, soldFor: null, soldAt: null, paidAt: null,
    createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T10:00:00Z', ...extra,
  };
}
const totals = (o: WorkOrder) => payoutTable(o).rows.map((r) => r.total);
const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + BigInt(x), 0n);
const fuel = (amount: number, claimantId: string | null = 'nova'): WorkOrderExpense => ({ label: 'QT fuel', amount, claimantId });

describe('work order payout', () => {
  describe('refinery and sale estimate', () => {
    // Stations, methods, materials and prices are READ from the reference list, never typed in here: that
    // list is maintained on its own and may change any value. Only the formula is this module's.
    const method = REFINING_METHODS[0];
    const station = REFINERIES.find((r) => Object.keys(r.bonus).length > 0) ?? REFINERIES[0];
    const [oreA, oreB] = materialsOf('ship');
    const ship = order({ kind: 'ship', refineryId: station.id, methodId: method.id, lines: [{ materialId: oreA.id, qty: 18 }, { materialId: oreB.id, qty: 5 }] });
    const factor = YIELD_FACTOR[method.yieldTier];
    const bonusOf = (id: string) => station.bonus[id] ?? 0;

    it('rounds the refined amount to the nearest unit: the three real refinery reports', () => {
      // raw x 0.85 x (1 + station bonus) x method factor 1, as reported by the terminal
      expect(refinedAmount(2872, -0.01)).toBe(2417); // 2416.788: floor would give 2416
      expect(refinedAmount(588, -0.02)).toBe(490); // 489.804: floor would give 489
      expect(refinedAmount(281, 0.02)).toBe(244); // 243.627: floor would give 243
    });

    it('rounds half up and down like round(), never like floor()', () => {
      expect(refinedAmount(2)).toBe(2); // 1.7
      expect(refinedAmount(10)).toBe(9); // 8.5
      expect(refinedAmount(3)).toBe(3); // 2.55
      expect(refinedAmount(4)).toBe(3); // 3.4
      expect(refinedAmount(100, 0, 0.7)).toBe(60); // 59.5
      expect(refinedAmount(0)).toBe(0);
      expect(refinedAmount(Number.NaN)).toBe(0);
      expect(refinedAmount(-5)).toBe(0);
    });

    it('refines ship ore with base recovery, the station bonus of that ore and the method factor', () => {
      expect(refinedScu(ship, ship.lines[0])).toBe(refinedAmount(18, bonusOf(oreA.id), factor));
      expect(refinedScu(ship, ship.lines[1])).toBe(refinedAmount(5, bonusOf(oreB.id), factor));
      // no station, no method: base recovery alone, 18 x 0.85 = 15.3
      expect(refinedScu({ kind: 'ship', refineryId: null, methodId: null }, ship.lines[0])).toBe(15);
      // 2 x 0.85 = 1.7: rounded to 2, where the old floor gave 1
      expect(refinedScu({ kind: 'ship', refineryId: null, methodId: null }, { materialId: oreA.id, qty: 2 })).toBe(2);
    });

    it('passes gems through as cSCU / 100 and salvage as entered', () => {
      expect(refinedScu(order({ kind: 'roc' }), { materialId: 'any-gem', qty: 340 })).toBe(3.4);
      expect(refinedScu(order({ kind: 'salvage' }), { materialId: 'any-salvage', qty: 24 })).toBe(24);
    });

    it('offers the estimate that prefills fee and run time from the method', () => {
      // 23 raw SCU
      expect(estimateRefinery(ship)).toEqual({ fee: Math.round(23 * FEE_PER_SCU[method.costTier]), minutes: Math.max(5, Math.round(23 * MINUTES_PER_SCU[method.speedTier])), feeSamples: 0, minutesSamples: 0 });
      const other = REFINING_METHODS[REFINING_METHODS.length - 1];
      expect(estimateRefinery({ ...ship, methodId: other.id })).toMatchObject({ fee: Math.round(23 * FEE_PER_SCU[other.costTier]), minutes: Math.max(5, Math.round(23 * MINUTES_PER_SCU[other.speedTier])) });
    });

    it('estimates nothing for orders that sell raw, without a method or without a haul', () => {
      const none = { fee: 0, minutes: 0, feeSamples: 0, minutesSamples: 0 };
      expect(estimateRefinery(order({ kind: 'roc', methodId: method.id, lines: [{ materialId: 'hadanite', qty: 24 }] }))).toEqual(none);
      expect(estimateRefinery(order({ kind: 'salvage', methodId: null, lines: [{ materialId: 'cm-rubble', qty: 24 }] }))).toEqual(none);
      // a refining salvage order whose haul holds nothing a refinery takes
      expect(estimateRefinery(order({ kind: 'salvage', methodId: method.id, lines: [{ materialId: 'rmc', qty: 24 }] }))).toEqual(none);
      expect(estimateRefinery({ ...ship, methodId: null })).toEqual(none);
      expect(estimateRefinery({ ...ship, lines: [] })).toEqual(none);
    });

    describe('salvage with a refinery step (F4)', () => {
      const levski = refineryById('nyx-levski')!;
      const refining = order({ kind: 'salvage', refineryId: levski.id, methodId: method.id, status: 'refining', lines: [{ materialId: 'cm-rubble', qty: 100 }, { materialId: 'cm-pebbles', qty: 40 }, { materialId: 'rmc', qty: 10 }] });
      const raw = order({ ...refining, refineryId: null, methodId: null, status: 'collected' });
      const cmat = materialById('cmat')!;
      const rmc = materialById('rmc')!;

      it('has the step exactly when a method is chosen; other kinds never get one from a method', () => {
        expect(usesRefinery(refining)).toBe(true);
        expect(usesRefinery(raw)).toBe(false);
        expect(usesRefinery({ kind: 'ship', methodId: null })).toBe(true);
        expect(usesRefinery({ kind: 'roc', methodId: method.id })).toBe(false);
        expect(usesRefinery({ kind: 'fps', methodId: method.id })).toBe(false);
      });

      it('refines only the raw structural salvage, with the station bonus and the method factor; RMC passes through', () => {
        expect(levski.bonus['cm-rubble']).toBe(0.09);
        expect(levski.bonus['cm-salvage']).toBe(0.08);
        expect(lineRefines(refining, refining.lines[0])).toBe(true);
        expect(lineRefines(refining, refining.lines[2])).toBe(false);
        expect(lineRefines(raw, raw.lines[0])).toBe(false);
        expect(refinedScu(refining, refining.lines[0])).toBe(refinedAmount(100, 0.09, factor));
        expect(refinedScu(refining, refining.lines[1])).toBe(refinedAmount(40, 0, factor));
        expect(refinedScu(refining, refining.lines[2])).toBe(10);
      });

      it('sells the refined amount at the price of Construction Materials (live price of the product first)', () => {
        const refined = refinedAmount(100, 0.09, factor) + refinedAmount(40, 0, factor);
        expect(estimateSale(refining)).toBe(Math.floor(refined * cmat.price + 10 * rmc.price));
        expect(estimateSale(refining, (id) => (id === 'cmat' ? 20000 : null))).toBe(Math.floor(refined * 20000 + 10 * rmc.price));
        // a price reported under the raw material's own id is never used: nobody buys it raw
        expect(lineValue(refining, refining.lines[0], (id) => (id === 'cm-rubble' ? 1 : null))).toBe(refinedAmount(100, 0.09, factor) * cmat.price);
      });

      it('counts raw structural salvage as 0 in an order without the step, the rest as before', () => {
        expect(estimateSale(raw)).toBe(10 * rmc.price);
        expect(estimateSale(order({ kind: 'salvage', lines: [{ materialId: 'rmc', qty: 24 }, { materialId: 'cmat', qty: 2 }] }))).toBe(24 * rmc.price + 2 * cmat.price);
      });

      it('estimates fee and run time from the refined raw amount only (140 of 150 SCU)', () => {
        expect(estimateRefinery(refining)).toMatchObject({ fee: Math.round(140 * FEE_PER_SCU[method.costTier]), minutes: Math.max(5, Math.round(140 * MINUTES_PER_SCU[method.speedTier])) });
      });

      it('pays a refined salvage order out like a mining order: the fee goes back to the owner first', () => {
        const sale = estimateSale(refining);
        const t = payoutTable({ ...refining, refineFee: 9000, saleEstimate: sale, expenses: [fuel(3000)] });
        expect(t.gross).toBe(sale);
        expect(t.costs).toBe(12000);
        expect(t.rows.map((r) => r.reimburse)).toEqual([9000, 3000, 0]);
        expect(sum(t.rows.map((r) => r.total))).toBe(BigInt(sale));
        const each = Math.floor((sale - 12000) / 3);
        expect(t.rows[2].total).toBe(each);
      });
    });

    describe('the estimate learns from the own orders (F1)', () => {
      const NOW = Date.parse('2026-12-01T12:00:00Z');
      const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
      const rough = estimateRefinery(ship, [], NOW);
      /** An own order of 10 raw SCU with the method of `ship`: fee and minutes are per-10-SCU values. */
      const past = (fee: number, minutes: number, extra: Partial<WorkOrder> = {}): WorkOrder =>
        order({ kind: 'ship', methodId: method.id, lines: [{ materialId: oreA.id, qty: 10 }], refineFee: fee, refineMinutes: minutes, refineFeeTyped: true, refineMinutesTyped: true, createdAt: daysAgo(3), ...extra });

      it('no samples: the rough guide', () => {
        expect(estimateRefinery(ship, [], NOW)).toEqual({ ...rough, feeSamples: 0, minutesSamples: 0 });
      });

      it('one sample: still the rough guide', () => {
        expect(estimateRefinery(ship, [past(500, 20)], NOW)).toEqual(rough);
      });

      it('two and more samples: the median per raw SCU times this haul, with the number of samples', () => {
        // 50 and 70 aUEC per SCU -> median 60; 2 and 4 min per SCU -> median 3; ship is 23 raw SCU
        expect(estimateRefinery(ship, [past(500, 20), past(700, 40)], NOW)).toEqual({ fee: 23 * 60, minutes: 69, feeSamples: 2, minutesSamples: 2 });
        // an outlier does not move a median of three: 50, 70, 900 -> 70
        expect(estimateRefinery(ship, [past(500, 20), past(700, 40), past(9000, 400)], NOW)).toMatchObject({ fee: 23 * 70, minutes: 23 * 4, feeSamples: 3, minutesSamples: 3 });
      });

      it('scales a sample by ITS raw amount', () => {
        const big = past(6000, 300, { lines: [{ materialId: oreA.id, qty: 100 }] }); // 60 / SCU, 3 min / SCU
        expect(estimateRefinery(ship, [big, past(600, 30)], NOW)).toMatchObject({ fee: 23 * 60, minutes: 69 });
      });

      it('learns per method: orders with another method teach nothing', () => {
        const other = REFINING_METHODS[REFINING_METHODS.length - 1];
        const history = [past(500, 20, { methodId: other.id }), past(700, 40, { methodId: other.id })];
        expect(estimateRefinery(ship, history, NOW)).toEqual(rough);
        expect(estimateRefinery({ ...ship, methodId: other.id }, history, NOW)).toMatchObject({ fee: 23 * 60, feeSamples: 2 });
      });

      it('ignores a value that followed the estimate, per field', () => {
        const followed = past(99999, 9999, { refineFeeTyped: false, refineMinutesTyped: false });
        expect(estimateRefinery(ship, [followed, followed, past(500, 20)], NOW)).toEqual(rough);
        // the fee was typed twice, the run time once: only the fee is learned
        const feeOnly = past(700, 9999, { refineMinutesTyped: false });
        expect(estimateRefinery(ship, [past(500, 20), feeOnly], NOW)).toEqual({ fee: 23 * 60, minutes: rough.minutes, feeSamples: 2, minutesSamples: 0 });
      });

      it('counts a salvage order with a refinery step like a mining order, by its refined raw amount', () => {
        const salvage = (fee: number) => past(fee, 20, { kind: 'salvage', lines: [{ materialId: 'cm-rubble', qty: 10 }, { materialId: 'rmc', qty: 500 }] });
        expect(estimateRefinery(ship, [salvage(500), salvage(700)], NOW)).toMatchObject({ fee: 23 * 60, feeSamples: 2 });
        // and the other way round: a refining salvage order learns from mining orders with the method
        const target = order({ kind: 'salvage', methodId: method.id, lines: [{ materialId: 'cm-salvage', qty: 10 }, { materialId: 'rmc', qty: 90 }] });
        expect(estimateRefinery(target, [past(500, 20), past(700, 40)], NOW)).toEqual({ fee: 600, minutes: 30, feeSamples: 2, minutesSamples: 2 });
        // a salvage order WITHOUT the step is never a sample, whatever its fields hold
        const raw = salvage(700);
        expect(estimateRefinery(ship, [past(500, 20), { ...raw, methodId: null }], NOW)).toEqual(rough);
      });

      it('drops samples that are too old, without a haul or without a value', () => {
        const old = past(700, 40, { createdAt: daysAgo(ESTIMATE_MAX_AGE_DAYS + 1) });
        expect(estimateRefinery(ship, [past(500, 20), old], NOW)).toEqual(rough);
        expect(estimateRefinery(ship, [past(500, 20), past(700, 40, { lines: [] }), past(0, 0)], NOW)).toEqual(rough);
        // the start of the refinery job dates a sample when there is one
        expect(estimateRefinery(ship, [past(500, 20), { ...old, refineStartedAt: daysAgo(1) }], NOW).feeSamples).toBe(2);
      });

      it('counts the newest samples only', () => {
        const cheap = Array.from({ length: ESTIMATE_MAX_SAMPLES }, (_, i) => past(100, 10, { createdAt: daysAgo(1 + i) }));
        const olderDear = Array.from({ length: 5 }, (_, i) => past(9000, 900, { createdAt: daysAgo(40 + i) }));
        expect(estimateRefinery(ship, [...olderDear, ...cheap], NOW)).toEqual({ fee: 230, minutes: 23, feeSamples: ESTIMATE_MAX_SAMPLES, minutesSamples: ESTIMATE_MAX_SAMPLES });
      });
    });

    it('estimates the sale from a given price and falls back to the list price', () => {
      const a = refinedScu(ship, ship.lines[0]);
      const b = refinedScu(ship, ship.lines[1]);
      expect(estimateSale(ship, (id) => (id === oreA.id ? 20000 : null))).toBe(Math.floor(a * 20000 + b * oreB.price));
      expect(estimateSale(ship, () => 7)).toBe((a + b) * 7);
      expect(estimateSale(ship)).toBe(Math.floor(a * oreA.price + b * oreB.price));
      expect(estimateSale(order({ lines: [{ materialId: 'unknown', qty: 5 }] }))).toBe(0);
    });
  });

  describe('split modes', () => {
    it('equal: the same share for everyone, the remainder to the owner', () => {
      const t = payoutTable(order({ soldFor: 100 }));
      expect(t.rows.map((r) => r.total)).toEqual([34, 33, 33]);
      expect(t.remainder).toBe(1);
      expect(t.rows.every((r) => r.fraction === 1 / 3)).toBe(true);
    });

    it('by role: the fixed weights pilot 1.25, turret 1, scout 0.75', () => {
      // weights 1.25 + 1 + 0.75 = 3 -> 300000 x (1.25, 1, 0.75) / 3
      expect(totals(order({ soldFor: 300000, shareMode: 'role' }))).toEqual([125000, 100000, 75000]);
    });

    it('by role: every role carries the agreed fixed weight', () => {
      expect(ROLE_WEIGHTS).toEqual({ pilot: 1.25, miner: 1, salvager: 1, turret: 1, scout: 0.75, hauler: 0.75, refiner: 0.5 });
      const crew = [member('p', 'pilot', { isOwner: true }), member('m', 'miner'), member('s', 'salvager'), member('t', 'turret'), member('sc', 'scout'), member('h', 'hauler'), member('r', 'refiner')];
      // sum of weights 6.25 -> 625000 gives 100000 per weight unit
      expect(totals(order({ soldFor: 625000, shareMode: 'role', crew }))).toEqual([125000, 100000, 100000, 100000, 75000, 75000, 50000]);
    });

    it('custom: share units, also with two decimals and a zero', () => {
      const crew = [{ ...OWNER, shares: 2 }, { ...NOVA, shares: 1 }, { ...BRASKO, shares: 0 }];
      expect(totals(order({ soldFor: 90000, shareMode: 'custom', crew }))).toEqual([60000, 30000, 0]);
      const fine = [{ ...OWNER, shares: 0.25 }, { ...NOVA, shares: 0.75 }];
      expect(totals(order({ soldFor: 1000, shareMode: 'custom', crew: fine }))).toEqual([250, 750]);
    });

    it('custom with all units at zero leaves everything with the owner', () => {
      const crew = CREW.map((m) => ({ ...m, shares: 0 }));
      expect(totals(order({ soldFor: 500, shareMode: 'custom', crew }))).toEqual([500, 0, 0]);
    });

    it('uses the estimate until the order is sold', () => {
      expect(payoutTable(order({ saleEstimate: 900 })).gross).toBe(900);
      expect(payoutTable(order({ saleEstimate: 900, soldFor: 600 })).gross).toBe(600);
    });
  });

  describe('reimbursement first', () => {
    it('refunds expenses and the refinery fee before the split', () => {
      const t = payoutTable(order({ soldFor: 100000, refineFee: 10000, expenses: [fuel(4200)] }));
      expect(t.costs).toBe(14200);
      expect(t.net).toBe(85800);
      expect(t.rows.map((r) => r.reimburse)).toEqual([10000, 4200, 0]);
      expect(t.rows.map((r) => r.share)).toEqual([28600, 28600, 28600]);
      expect(sum(t.rows.map((r) => r.total))).toBe(100000n);
    });

    it('counts an expense without a known claimant for the owner', () => {
      const t = payoutTable(order({ soldFor: 10000, expenses: [fuel(1000, null), fuel(500, 'gone')] }));
      expect(t.rows[0].reimburse).toBe(1500);
      expect(sum(t.rows.map((r) => r.total))).toBe(10000n);
    });
  });

  describe('shortfall rule "reimburse" (start value): pro rata, no share', () => {
    const poor = order({ soldFor: 3400, refineFee: 2000, expenses: [fuel(6000)] });

    it('refunds every claim pro rata and shares nothing', () => {
      const t = payoutTable(poor);
      expect(t.shortfall).toBe(4600);
      expect(t.net).toBe(-4600);
      // owner 2000 x 3400 / 8000 = 850, nova 6000 x 3400 / 8000 = 2550
      expect(t.rows.map((r) => r.reimburse)).toEqual([850, 2550, 0]);
      expect(t.rows.every((r) => r.share === 0)).toBe(true);
      expect(t.rows.every((r) => r.total >= 0)).toBe(true);
    });

    it('still sums to the sale, the rounding leftover goes to the owner refund', () => {
      const t = payoutTable(order({ soldFor: 100, refineFee: 0, expenses: [fuel(333), fuel(333, 'brasko'), fuel(334, null)] }));
      expect(t.rows.map((r) => r.reimburse)).toEqual([34, 33, 33]);
      expect(t.remainder).toBe(1);
      expect(sum(t.rows.map((r) => r.total))).toBe(100n);
    });

    it('pays nothing when nothing was sold', () => {
      expect(totals(order({ soldFor: 0, expenses: [fuel(500)] }))).toEqual([0, 0, 0]);
    });
  });

  describe('shortfall rule "split": full refund, the loss by the same weights', () => {
    const poor = order({ soldFor: 3400, refineFee: 2000, expenses: [fuel(6000)], shortfallRule: 'split' });

    it('refunds in full and books the loss as a negative share (equal)', () => {
      const t = payoutTable(poor);
      expect(t.shortfall).toBe(4600);
      expect(t.rows.map((r) => r.reimburse)).toEqual([2000, 6000, 0]);
      // loss 4600 / 3 = 1533 each, the leftover 1 aUEC stays with the owner
      expect(t.rows.map((r) => r.share)).toEqual([-1534, -1533, -1533]);
      expect(t.rows.map((r) => r.total)).toEqual([466, 4467, -1533]);
      expect(t.remainder).toBe(-1);
      expect(sum(t.rows.map((r) => r.total))).toBe(3400n);
    });

    it('splits the loss by role weights', () => {
      // loss 3000, weights 1.25 / 1 / 0.75 of 3
      const t = payoutTable(order({ soldFor: 0, expenses: [fuel(3000, null)], shortfallRule: 'split', shareMode: 'role' }));
      expect(t.rows.map((r) => r.share)).toEqual([-1250, -1000, -750]);
      expect(t.rows.map((r) => r.total)).toEqual([1750, -1000, -750]);
      expect(sum(t.rows.map((r) => r.total))).toBe(0n);
    });

    it('splits the loss by custom shares; a member with no units carries none', () => {
      const crew = [{ ...OWNER, shares: 1 }, { ...NOVA, shares: 3 }, { ...BRASKO, shares: 0 }];
      const t = payoutTable(order({ soldFor: 1000, expenses: [fuel(5000, null)], shortfallRule: 'split', shareMode: 'custom', crew }));
      expect(t.rows.map((r) => r.share)).toEqual([-1000, -3000, 0]);
      expect(t.rows.map((r) => r.total)).toEqual([4000, -3000, 0]);
    });

    it('is the same table as "reimburse" whenever the sale covers the costs', () => {
      const base = { soldFor: 50000, refineFee: 3000, expenses: [fuel(4200)], shareMode: 'role' as ShareMode };
      expect(payoutTable(order({ ...base, shortfallRule: 'split' }))).toEqual(payoutTable(order({ ...base, shortfallRule: 'reimburse' })));
    });

    it('leaves the whole loss with the owner when nobody carries a weight', () => {
      const crew = CREW.map((m) => ({ ...m, shares: 0 }));
      expect(totals(order({ soldFor: 0, expenses: [fuel(900)], shortfallRule: 'split', shareMode: 'custom', crew }))).toEqual([-900, 900, 0]);
    });
  });

  describe('sum invariant', () => {
    it('the rows sum to the sale for every mode and both rules; most cases carry expenses, non-owner claimants and a shortfall', () => {
      // Deterministic pseudo-random cases, so a failure is reproducible. The LCG runs in 32-bit integers
      // (Math.imul): multiplied as doubles it leaves 2^53 and degenerates after a few draws, which is why the
      // old version of this test saw expenses in 5 of 900 cases. The weak low bits are dropped.
      let seed = 20261130;
      const next24 = () => {
        seed = (Math.imul(seed, 1103515245) + 12345) | 0;
        return (seed >>> 8) & 0xffffff;
      };
      const rnd = (max: number) => (max <= 0x1000000 ? next24() % max : (next24() * 0x1000000 + next24()) % max);
      const roles: CrewRole[] = ['pilot', 'miner', 'turret', 'scout', 'hauler', 'refiner', 'salvager'];
      const seen = { cases: 0, expenses: 0, nonOwnerClaim: 0, short: 0, shortNonOwnerClaim: 0, paysIn: 0, covered: 0 };
      for (const shareMode of ['equal', 'role', 'custom'] as ShareMode[]) {
        for (const shortfallRule of ['reimburse', 'split'] as ShortfallRule[]) {
          for (let i = 0; i < 150; i++) {
            const n = 1 + rnd(7);
            const ownerAt = rnd(n);
            const crew = Array.from({ length: n }, (_, k) => member(`m${k}`, roles[rnd(7)], { isOwner: k === ownerAt, shares: rnd(500) / 100 }));
            // nine of ten cases have 1-4 expenses; three of four claimants are named (m<n> is nobody = the owner)
            const expenses = Array.from({ length: rnd(10) === 0 ? 0 : 1 + rnd(4) }, () => fuel(1 + rnd(2_000_000), rnd(4) === 0 ? null : `m${rnd(n + 1)}`));
            const refineFee = rnd(500_000);
            const costs = refineFee + expenses.reduce((s, e) => s + e.amount, 0);
            // half of the cases sell below their costs, the rest small or far past 2^31
            const kind = rnd(4);
            const soldFor = kind < 2 ? rnd(costs + 1) : kind === 2 ? rnd(3_000_000) : rnd(2_000_000_000) * (1 + rnd(4_000_000));
            const t = payoutTable(order({ crew, expenses, refineFee, soldFor, shareMode, shortfallRule }));

            expect(sum(t.rows.map((r) => r.total))).toBe(BigInt(t.gross));
            expect(t.rows.every((r) => Number.isSafeInteger(r.total) && r.total === r.share + r.reimburse)).toBe(true);
            expect(t.exact).toBe(true);
            expect(t.costs).toBe(costs);
            expect(sum(t.rows.map((r) => r.reimburse)) <= BigInt(costs)).toBe(true);
            if (t.shortfall === 0) {
              // covered: every claim comes back in full, and nobody pays in
              expect(sum(t.rows.map((r) => r.reimburse))).toBe(BigInt(costs));
              expect(t.rows.every((r) => r.share >= 0)).toBe(true);
            } else if (shortfallRule === 'reimburse') {
              expect(t.rows.every((r) => r.share === 0 && r.total >= 0)).toBe(true);
            } else {
              expect(sum(t.rows.map((r) => r.reimburse))).toBe(BigInt(costs));
              expect(t.rows.every((r) => r.share <= 0)).toBe(true);
            }

            const nonOwner = expenses.some((e) => e.claimantId !== null && e.claimantId !== `m${ownerAt}` && crew.some((m) => m.id === e.claimantId));
            seen.cases++;
            if (expenses.length) seen.expenses++;
            if (nonOwner) seen.nonOwnerClaim++;
            if (t.shortfall > 0) seen.short++;
            else seen.covered++;
            if (t.shortfall > 0 && nonOwner) seen.shortNonOwnerClaim++;
            if (t.rows.some((r) => !r.member.isOwner && r.total < 0)) seen.paysIn++;
          }
        }
      }
      // The generator must really produce what the name says (the reviewer counted 5 / 1 / 1 before).
      expect(seen.cases).toBe(900);
      expect(seen.expenses).toBeGreaterThan(750);
      expect(seen.nonOwnerClaim).toBeGreaterThan(450);
      expect(seen.short).toBeGreaterThan(350);
      expect(seen.covered).toBeGreaterThan(250);
      expect(seen.shortNonOwnerClaim).toBeGreaterThan(200);
      expect(seen.paysIn).toBeGreaterThan(50);
    });

    it('two crew rows with one id still sum to the sale (the claim and the remainder go to one row)', () => {
      const twin = [OWNER, NOVA, { ...NOVA, name: 'twin' }];
      const t = payoutTable(order({ crew: twin, soldFor: 100, expenses: [fuel(10)] }));
      expect(sum(t.rows.map((r) => r.total))).toBe(100n);
      expect(t.rows.map((r) => r.reimburse)).toEqual([0, 10, 0]);
      const owners = [OWNER, { ...OWNER }, NOVA];
      expect(sum(payoutTable(order({ crew: owners, soldFor: 100 })).rows.map((r) => r.total))).toBe(100n);
    });

    it('a sale that is not a finite number reads as "not sold": the estimate counts', () => {
      expect(payoutTable(order({ soldFor: Number.NaN, saleEstimate: 900 })).gross).toBe(900);
      expect(payoutTable(order({ soldFor: Number.POSITIVE_INFINITY, saleEstimate: 900 })).gross).toBe(900);
      expect(payoutTable(order({ soldFor: 0, saleEstimate: 900 })).gross).toBe(0);
    });

    it('an empty crew gives no rows instead of losing money silently', () => {
      const t = payoutTable(order({ crew: [], soldFor: 500 }));
      expect(t.rows).toEqual([]);
      expect(t.gross).toBe(500);
    });
  });

  describe('large amounts', () => {
    it('is exact past 2 billion aUEC (the 32-bit limit)', () => {
      const t = payoutTable(order({ soldFor: 3_000_000_001 }));
      expect(t.rows.map((r) => r.total)).toEqual([1_000_000_001, 1_000_000_000, 1_000_000_000]);
      expect(sum(t.rows.map((r) => r.total))).toBe(3_000_000_001n);
    });

    it('is exact at the supported limit of 9e15 aUEC', () => {
      expect(MAX_AUEC).toBe(9_000_000_000_000_000);
      expect(Number.isSafeInteger(MAX_AUEC)).toBe(true);
      const seven = Array.from({ length: 7 }, (_, k) => member(`m${k}`, 'miner', { isOwner: k === 0 }));
      const t = payoutTable(order({ crew: seven, soldFor: MAX_AUEC }));
      const each = BigInt(MAX_AUEC) / 7n;
      expect(t.rows.slice(1).every((r) => BigInt(r.total) === each)).toBe(true);
      expect(BigInt(t.rows[0].total)).toBe(BigInt(MAX_AUEC) - each * 6n);
      expect(sum(t.rows.map((r) => r.total))).toBe(BigInt(MAX_AUEC));
      expect(t.exact).toBe(true);
    });

    it('is exact by role and with costs at the limit', () => {
      const t = payoutTable(order({ soldFor: MAX_AUEC, shareMode: 'role', refineFee: 2_147_483_648, expenses: [fuel(4_294_967_296)] }));
      expect(sum(t.rows.map((r) => r.total))).toBe(BigInt(MAX_AUEC));
      const pool = BigInt(MAX_AUEC) - 2_147_483_648n - 4_294_967_296n;
      expect(BigInt(t.rows[1].share)).toBe((pool * 100n) / 300n);
      expect(BigInt(t.rows[2].share)).toBe((pool * 75n) / 300n);
    });

    it('splits a loss of 9e15 exactly', () => {
      const t = payoutTable(order({ soldFor: 0, expenses: [fuel(MAX_AUEC, null)], shortfallRule: 'split' }));
      expect(sum(t.rows.map((r) => r.total))).toBe(0n);
      expect(BigInt(t.rows[1].total)).toBe(-(BigInt(MAX_AUEC) / 3n));
      expect(t.exact).toBe(true);
    });

    it('cuts an amount past the limit down to it and never returns an unsafe number', () => {
      expect(whole(MAX_AUEC + 1000)).toBe(MAX_AUEC);
      expect(whole(Number.MAX_SAFE_INTEGER)).toBe(MAX_AUEC);
      expect(whole(-5)).toBe(0);
      expect(whole(Number.NaN)).toBe(0);
      expect(whole(12.9)).toBe(12);
      expect(payoutTable(order({ soldFor: 2 ** 60 })).gross).toBe(MAX_AUEC);
    });

    it('flags a table whose costs leave the exact range', () => {
      const t = payoutTable(order({ soldFor: 1, expenses: [fuel(MAX_AUEC), fuel(MAX_AUEC)], shortfallRule: 'split' }));
      expect(t.exact).toBe(false);
    });
  });

  describe('status and timer', () => {
    it('walks the status flow per kind', () => {
      expect(statusFlow({ kind: 'ship', methodId: 'dinyx' })).toEqual(['refining', 'ready', 'sold', 'paid']);
      expect(statusFlow({ kind: 'salvage', methodId: null })).toEqual(['collected', 'sold', 'paid']);
      expect(statusFlow({ kind: 'roc', methodId: 'dinyx' })).toEqual(['collected', 'sold', 'paid']);
      expect(nextStatus({ kind: 'ship', methodId: 'dinyx', status: 'refining' })).toBe('ready');
      expect(nextStatus({ kind: 'salvage', methodId: null, status: 'paid' })).toBeNull();
    });

    it('F4: a salvage order with a refinery step walks the mining flow, without it the old one', () => {
      const refining = { kind: 'salvage' as const, methodId: 'dinyx' };
      expect(statusFlow(refining)).toEqual(['refining', 'ready', 'sold', 'paid']);
      expect(nextStatus({ ...refining, status: 'refining' })).toBe('ready');
      expect(nextStatus({ ...refining, status: 'ready' })).toBe('sold');
      expect(nextStatus({ ...refining, status: 'sold' })).toBe('paid');
      // 'collected' is not a step of a refining order
      expect(nextStatus({ ...refining, status: 'collected' })).toBeNull();
      expect(nextStatus({ kind: 'salvage', methodId: null, status: 'collected' })).toBe('sold');
      const started = { status: 'refining' as const, refineStartedAt: '2026-11-30T10:00:00Z', refineMinutes: 30 };
      expect(refineRemainingMs(started, Date.parse('2026-11-30T10:10:00Z'))).toBe(20 * 60_000);
    });

    it('counts the refinery timer down only while refining', () => {
      const o = { status: 'refining' as const, refineStartedAt: '2026-11-30T10:00:00Z', refineMinutes: 90 };
      expect(refineRemainingMs(o, Date.parse('2026-11-30T10:30:00Z'))).toBe(60 * 60_000);
      expect(refineRemainingMs({ ...o, status: 'ready' }, 0)).toBeNull();
      expect(formatDuration(125 * 60_000)).toEqual({ h: 2, m: 5 });
      expect(formatDuration(-5)).toEqual({ h: 0, m: 0 });
    });
  });
});
