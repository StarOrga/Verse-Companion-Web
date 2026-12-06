import type { TerminalPrice } from './commodity-prices.util';
import { isOutlierValue, median, priceOutliers } from './price-outliers';

function p(over: Partial<TerminalPrice>): TerminalPrice {
  return {
    commodityId: 1, commodity: 'Osoian Hides', terminalId: 1, terminal: 'T', system: 'Stanton', place: null,
    buy: null, sell: null, updatedAt: null, scuBuy: null, scuSell: null, ...over,
  };
}

describe('price outliers (r11-oq-uex-outliers)', () => {
  it('median of odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
  });

  it('flags a value above 3x or below a third of the median, not at the bounds', () => {
    const sample = [100, 100, 100, 301];
    expect(isOutlierValue(301, sample)).toBe(true);
    expect(isOutlierValue(300, [100, 100, 100, 300])).toBe(false);
    expect(isOutlierValue(33, [100, 100, 100, 33])).toBe(true);
    expect(isOutlierValue(34, [100, 100, 100, 34])).toBe(false);
  });

  it('needs at least three reports of the same side', () => {
    expect(isOutlierValue(23_000_000, [100, 23_000_000])).toBe(false);
    expect(isOutlierValue(23_000_000, [100, 110, 23_000_000])).toBe(true);
  });

  it('flags per side and commodity across terminals', () => {
    const o = priceOutliers([
      p({ terminalId: 1, sell: 870_000, buy: 283_500 }),
      p({ terminalId: 2, sell: 9_000, buy: 7_000 }),
      p({ terminalId: 3, sell: 9_500 }),
      p({ terminalId: 4, sell: 10_000 }),
      // Another commodity with the same values is its own group.
      p({ commodityId: 2, terminalId: 1, sell: 870_000 }),
      p({ commodityId: 2, terminalId: 2, sell: 860_000 }),
      p({ commodityId: 2, terminalId: 3, sell: 880_000 }),
    ]);
    expect(o.has('sell', 1, 1)).toBe(true);
    expect(o.has('sell', 1, 2)).toBe(false);
    // Only two buy reports: never flagged, however far apart.
    expect(o.has('buy', 1, 1)).toBe(false);
    expect(o.has('sell', 2, 1)).toBe(false);
    expect(o.size).toBe(1);
  });

  it('ignores missing and zero prices', () => {
    const o = priceOutliers([p({ terminalId: 1, sell: 0 }), p({ terminalId: 2, sell: 100 }), p({ terminalId: 3, sell: 100 })]);
    expect(o.size).toBe(0);
  });
});
