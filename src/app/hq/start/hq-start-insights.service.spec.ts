import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { HqStatsService, normalizeStats } from '../data/hq-stats.service';
import { HqAppConnectionService } from '../now/hq-app-connection.service';
import { HqLiveStore } from '../now/hq-live.store';
import { HqStartInsightsService } from './hq-start-insights.service';

/** Rows the API answers at most, whatever `limit` asks for (supabase/config.toml, max_rows). */
const API_ROWS = 1000;

describe('HqStartInsightsService', () => {
  async function shopInsights(onServer: number): Promise<string[]> {
    const rows = Array.from({ length: onServer }, (_, i) => ({ type: 'shop.purchase', at: new Date(Date.now() - i * 60_000).toISOString(), data: { shop: 'Dumpers Depot' } }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: HqStatsService, useValue: { fetch: async () => normalizeStats(null, '30d') } },
        { provide: HqAppConnectionService, useValue: { gameLive: signal(false) } },
        { provide: HqLiveStore, useValue: { fetchEventsOfTypes: async (_u: string, types: readonly string[], _s: string, limit: number) => (types.includes('shop.purchase') ? rows.slice(0, Math.min(limit, API_ROWS)) : []) } },
      ],
    });
    const svc = TestBed.inject(HqStartInsightsService);
    await svc.load();
    expect(svc.error()).toBeNull();
    return svc.insights().filter((i) => JSON.stringify(i).includes('Dumpers')).map((i) => i.id);
  }

  it('claims no most visited shop from a read the API cut off', async () => {
    expect((await shopInsights(40)).length).toBeGreaterThan(0);
    expect(await shopInsights(1500)).toEqual([]);
  });
});
