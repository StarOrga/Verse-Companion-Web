import { estimate, nextStatus, refinedScu, statusFlow } from './mining-proto.calc';
import { demoOrders } from './mining-proto.store';
import { WorkOrder } from './mining-proto.types';

describe('mining prototype calc', () => {
  const [ship, salvage, roc] = demoOrders(Date.parse('2026-11-29T12:00:00Z'));

  it('refines ship ore with base recovery, station bonus and method factor', () => {
    // 18 × 0.85 × 1.06 (HUR-L2 quantanium) × 1 (Dinyx) = 16.2 → 16
    expect(refinedScu(ship, ship.lines[0])).toBe(16);
  });

  it('passes gems through as cSCU / 100 and salvage as entered', () => {
    expect(refinedScu(roc, roc.lines[0])).toBe(3.4);
    expect(refinedScu(salvage, salvage.lines[0])).toBe(24);
  });

  it('pays out exactly the sale, reimbursing expenses first', () => {
    for (const o of [ship, salvage, roc]) {
      const e = estimate(o);
      const paid = e.payouts.reduce((s, p) => s + p.total, 0);
      expect(paid).toBe(e.gross);
    }
    const e = estimate(salvage);
    const owner = e.payouts.find((p) => p.member.isOwner);
    expect(owner?.reimburse).toBe(6800);
  });

  it('splits by custom shares', () => {
    const e = estimate(roc);
    expect(e.payouts[0].fraction).toBeCloseTo(2 / 3, 5);
  });

  it('reimburses pro rata and shares nothing when the sale does not cover costs', () => {
    const poor: WorkOrder = { ...salvage, soldFor: 3400 };
    const e = estimate(poor);
    expect(e.net).toBe(0);
    expect(e.payouts.reduce((s, p) => s + p.total, 0)).toBe(3400);
  });

  it('walks the status flow per kind', () => {
    expect(statusFlow('ship')).toEqual(['refining', 'ready', 'sold', 'paid']);
    expect(statusFlow('salvage')).toEqual(['collected', 'sold', 'paid']);
    expect(nextStatus({ kind: 'salvage', status: 'paid' })).toBeNull();
  });
});
