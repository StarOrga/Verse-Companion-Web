import { describe, expect, it } from 'vitest';
import { priceAge, STALE_PRICE_DAYS } from './price-age';

const t = (k: string, p?: Record<string, unknown>) => `${k}:${p?.['n'] ?? ''}`;
const NOW = Date.parse('2026-11-29T12:00:00Z');

describe('priceAge', () => {
  it('is null without a usable date', () => {
    expect(priceAge(null, NOW, t)).toBeNull();
    expect(priceAge(undefined, NOW, t)).toBeNull();
    expect(priceAge('not a date', NOW, t)).toBeNull();
  });

  it('reads a fresh price as relative time and not stale', () => {
    expect(priceAge('2026-11-26T12:00:00Z', NOW, t)).toEqual({ text: 'news.relative.days:3', stale: false });
  });

  it('marks a price older than the threshold as stale', () => {
    const old = new Date(NOW - (STALE_PRICE_DAYS + 1) * 86_400_000).toISOString();
    expect(priceAge(old, NOW, t)?.stale).toBe(true);
    const edge = new Date(NOW - (STALE_PRICE_DAYS - 1) * 86_400_000).toISOString();
    expect(priceAge(edge, NOW, t)?.stale).toBe(false);
  });
});
