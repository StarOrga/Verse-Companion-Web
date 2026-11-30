import { ROLE_WEIGHTS } from './work-order-reference';
import {
  estimateRefinery,
  estimateSale,
  formatDuration,
  nextStatus,
  payoutTable,
  refineRemainingMs,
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
    refineryId: null, methodId: null, refineStartedAt: null, refineMinutes: 0, refineFee: 0, shareMode: 'equal',
    shortfallRule: 'reimburse', saleEstimate: 0, soldFor: null, soldAt: null, paidAt: null,
    createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T10:00:00Z', ...extra,
  };
}
const totals = (o: WorkOrder) => payoutTable(o).rows.map((r) => r.total);
const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + BigInt(x), 0n);
const fuel = (amount: number, claimantId: string | null = 'nova'): WorkOrderExpense => ({ label: 'QT fuel', amount, claimantId });

describe('work order payout', () => {
  describe('refinery and sale estimate', () => {
    const ship = order({ kind: 'ship', refineryId: 'hur-l2', methodId: 'dinyx', lines: [{ materialId: 'quantanium', qty: 18 }, { materialId: 'gold', qty: 5 }] });

    it('refines ship ore with base recovery, station bonus and method factor', () => {
      // 18 x 0.85 x 1.06 (HUR-L2) x 1 (Dinyx) = 16.2 -> 16
      expect(refinedScu(ship, ship.lines[0])).toBe(16);
    });

    it('passes gems through as cSCU / 100 and salvage as entered', () => {
      expect(refinedScu(order({ kind: 'roc' }), { materialId: 'hadanite', qty: 340 })).toBe(3.4);
      expect(refinedScu(order({ kind: 'salvage' }), { materialId: 'rmc', qty: 24 })).toBe(24);
    });

    it('offers the estimate that prefills fee and run time from the method', () => {
      // 23 raw SCU, Dinyx: cost tier 1 = 60 aUEC / SCU, speed tier 3 = 3 min / SCU
      expect(estimateRefinery(ship)).toEqual({ fee: 1380, minutes: 69 });
      expect(estimateRefinery({ ...ship, methodId: 'xcr' })).toEqual({ fee: 4140, minutes: 23 });
    });

    it('estimates nothing for kinds that sell raw, without a method or without a haul', () => {
      expect(estimateRefinery(order({ kind: 'salvage', methodId: 'dinyx', lines: [{ materialId: 'rmc', qty: 24 }] }))).toEqual({ fee: 0, minutes: 0 });
      expect(estimateRefinery({ ...ship, methodId: null })).toEqual({ fee: 0, minutes: 0 });
      expect(estimateRefinery({ ...ship, lines: [] })).toEqual({ fee: 0, minutes: 0 });
    });

    it('estimates the sale from a given price and falls back to the list price', () => {
      // quantanium 16 SCU, gold floor(5 x 0.85) = 4 SCU
      expect(estimateSale(ship, (id) => (id === 'quantanium' ? 20000 : null))).toBe(16 * 20000 + 4 * 6100);
      expect(estimateSale(ship)).toBe(16 * 21000 + 4 * 6100);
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
    it('the rows sum to the sale for every mode, both rules, with and without a shortfall', () => {
      // Deterministic pseudo-random cases (LCG), so a failure is reproducible.
      let seed = 20261130;
      const rnd = (max: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed % max;
      };
      const roles: CrewRole[] = ['pilot', 'miner', 'turret', 'scout', 'hauler', 'refiner', 'salvager'];
      let cases = 0;
      for (const shareMode of ['equal', 'role', 'custom'] as ShareMode[]) {
        for (const shortfallRule of ['reimburse', 'split'] as ShortfallRule[]) {
          for (let i = 0; i < 150; i++) {
            const n = 1 + rnd(7);
            const crew = Array.from({ length: n }, (_, k) => member(`m${k}`, roles[rnd(7)], { isOwner: k === 0, shares: rnd(500) / 100 }));
            const expenses = Array.from({ length: rnd(4) }, () => fuel(rnd(2_000_000), rnd(3) === 0 ? null : `m${rnd(n + 1)}`));
            const soldFor = rnd(3) === 0 ? rnd(1000) : rnd(2_000_000_000) * (1 + rnd(4_000_000));
            const t = payoutTable(order({ crew, expenses, refineFee: rnd(500_000), soldFor, shareMode, shortfallRule }));
            expect(sum(t.rows.map((r) => r.total))).toBe(BigInt(t.gross));
            expect(t.rows.every((r) => Number.isSafeInteger(r.total) && r.total === r.share + r.reimburse)).toBe(true);
            expect(t.exact).toBe(true);
            if (shortfallRule === 'reimburse') expect(t.rows.every((r) => r.total >= 0)).toBe(true);
            cases++;
          }
        }
      }
      expect(cases).toBe(900);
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
      expect(statusFlow('ship')).toEqual(['refining', 'ready', 'sold', 'paid']);
      expect(statusFlow('salvage')).toEqual(['collected', 'sold', 'paid']);
      expect(nextStatus({ kind: 'ship', status: 'refining' })).toBe('ready');
      expect(nextStatus({ kind: 'salvage', status: 'paid' })).toBeNull();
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
