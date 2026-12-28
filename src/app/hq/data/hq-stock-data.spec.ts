import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SupabaseClientProvider } from '../../core/supabase.client';
import type { HqInventoryItemRow, HqInventorySnapshotRow } from './hq-db.types';
import { HQ_STOCK_STALE_DAYS, groupLocations, parsePreviousSnapshot, snapshotAge } from './hq-inventory.service';
import { HqStatsService, bucketKeys, normalizeStats, zeroFill } from './hq-stats.service';

const NOW = Date.UTC(2026, 10, 1, 12, 0, 0); // Sunday 2026-11-01
const DAY = 86_400_000;

describe('snapshotAge', () => {
  it('counts minutes, hours and days', () => {
    expect(snapshotAge(new Date(NOW - 5 * 60_000).toISOString(), NOW)).toEqual({ unit: 'minutes', n: 5, stale: false });
    expect(snapshotAge(new Date(NOW - 3 * 3_600_000).toISOString(), NOW)).toEqual({ unit: 'hours', n: 3, stale: false });
    expect(snapshotAge(new Date(NOW - 2 * DAY).toISOString(), NOW)).toEqual({ unit: 'days', n: 2, stale: false });
  });

  it('turns stale exactly from 7 days', () => {
    expect(snapshotAge(new Date(NOW - (HQ_STOCK_STALE_DAYS * DAY - 1)).toISOString(), NOW).stale).toBe(false);
    expect(snapshotAge(new Date(NOW - HQ_STOCK_STALE_DAYS * DAY).toISOString(), NOW).stale).toBe(true);
  });

  it('treats a future or invalid timestamp as just now', () => {
    expect(snapshotAge(new Date(NOW + DAY).toISOString(), NOW).stale).toBe(false);
    expect(snapshotAge('nope', NOW).n).toBe(0);
  });
});

describe('groupLocations', () => {
  const snap = (location: string, taken_at: string): HqInventorySnapshotRow => ({
    user_id: 'u', location, system: null, source: 'manual', taken_at, item_count: 0, created_at: taken_at, updated_at: taken_at,
  });
  const item = (location: string, name: string, unit: 'pcs' | 'scu'): HqInventoryItemRow => ({
    user_id: 'u', location, name, class_name: null, qty: 2, unit, updated_at: '',
  });

  it('is empty without data', () => {
    expect(groupLocations([], [])).toEqual([]);
  });

  it('sorts newest first and splits materials from pieces', () => {
    const out = groupLocations(
      [snap('A', '2026-10-01T00:00:00Z'), snap('B', '2026-10-20T00:00:00Z')],
      [item('B', 'Gold', 'scu'), item('B', 'Medpen', 'pcs'), item('A', 'Kupfer', 'scu')],
    );
    expect(out.map((l) => l.snapshot.location)).toEqual(['B', 'A']);
    expect(out[0].materials.map((i) => i.name)).toEqual(['Gold']);
    expect(out[0].pieces.map((i) => i.name)).toEqual(['Medpen']);
  });
});

describe('stats zero-fill', () => {
  it('lists the days from the one `now - 7 days` falls into up to today', () => {
    const keys = bucketKeys('7d', 'day', NOW);
    expect(keys.length).toBe(8);
    expect(keys[7]).toBe('2026-11-01');
    expect(keys[0]).toBe('2026-10-25');
  });

  it('starts week buckets at the Monday of the week `now - days` falls into, on every weekday', () => {
    for (const range of ['30d', '90d'] as const) {
      const days = range === '30d' ? 30 : 90;
      for (let i = 0; i < 7; i++) {
        const now = NOW + i * DAY;
        const oldestEvent = new Date(now - days * DAY);
        const monday = new Date(oldestEvent.getTime() - ((oldestEvent.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
        expect(bucketKeys(range, 'week', now)[0]).toBe(monday);
      }
    }
  });

  it('keeps the oldest partial week, so the chart adds up to the total', () => {
    // Monday 2026-11-09: 30 days back is Saturday 2026-10-10, so the server still counts the week of 2026-10-05.
    const s = normalizeStats(
      { bucket: 'week', missions: { total: 5, series: [{ bucket: '2026-10-05', value: 3 }, { bucket: '2026-11-09', value: 2 }] } } as never,
      '30d',
      Date.UTC(2026, 10, 9, 12),
    );
    expect(s.missions.series.length).toBe(6);
    expect(s.missions.series.reduce((n, p) => n + p.value, 0)).toBe(s.missions.total);
  });

  it('fills gaps with zeros and keeps given values', () => {
    const out = zeroFill([{ bucket: '2026-10-30T00:00:00Z', value: 4 }], '7d', 'day', NOW);
    expect(out.map((p) => p.value)).toEqual([0, 0, 0, 0, 0, 4, 0, 0]);
  });

  it('normalizes null / empty data to zeros, not an error', () => {
    const s = normalizeStats(null, '30d', NOW);
    expect(s.auec.series.length).toBe(5);
    expect(s.missions.total).toBe(0);
    expect(s.deaths_claims.series.every((p) => p.deaths === 0 && p.claims === 0)).toBe(true);
    expect([s.fines.total, s.fines.amount, s.fuel.total]).toEqual([0, 0, 0]);
    expect(s.fines.series.length).toBe(5);
  });

  it('reads fines with their amount and fuel warnings, garbage as zero (#1191)', () => {
    const s = normalizeStats({ fines: { total: 2, amount: 'x' as unknown as number, series: [] }, fuel: { total: 4, series: [] } } as never, '7d', NOW);
    expect([s.fines.total, s.fines.amount, s.fuel.total]).toEqual([2, 0, 4]);
    expect(s.fuel.series.length).toBe(8);
  });
});

describe('HqStatsService', () => {
  function make(rpc: Mock): HqStatsService {
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseClientProvider, useValue: { client: { rpc } } }],
    });
    return TestBed.inject(HqStatsService);
  }

  it('loads and zero-fills', async () => {
    const svc = make(vi.fn().mockName('rpc').mockResolvedValue({ data: { range: '7d', bucket: 'day', missions: { total: 2, series: [] } }, error: null }));
    await svc.load('7d');
    expect(svc.stats()?.missions.total).toBe(2);
    expect(svc.stats()?.missions.series.length).toBe(8);
    expect(svc.error()).toBeNull();
  });

  it('records an error key on failure', async () => {
    const svc = make(vi.fn().mockName('rpc').mockResolvedValue({ data: null, error: new Error('boom') }));
    await svc.load('7d');
    expect(svc.error()).toMatch(/^errors\./);
    expect(svc.stats()).toBeNull();
  });
});

describe('parsePreviousSnapshot', () => {
  it('reads the desktop shape { snapshot, items } from docs/contracts/hq-live.md', () => {
    const snap = parsePreviousSnapshot({
      snapshot: { location: 'Area18', system: 'Stanton', source: 'ocr', taken_at: '2026-10-30T10:00:00Z' },
      items: [{ name: 'Gold', class_name: null, qty: 4, unit: 'scu' }],
    });
    expect(snap?.location).toBe('Area18');
    expect(snap?.source).toBe('ocr');
    expect(snap?.items).toEqual([{ name: 'Gold', class_name: null, qty: 4, unit: 'scu' }]);
  });

  it('still reads the flat shape and rejects a snapshot without location', () => {
    expect(parsePreviousSnapshot({ location: 'Lorville', items: [] })?.location).toBe('Lorville');
    expect(parsePreviousSnapshot({ snapshot: {}, items: [] })).toBeNull();
  });
});
