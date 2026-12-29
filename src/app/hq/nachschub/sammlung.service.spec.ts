import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { chainArgs, fakeSupabase } from '../../testing/fake-supabase';
import { HqInventoryService } from '../data/hq-inventory.service';
import { SammlungService } from './sammlung.service';

describe('SammlungService.load', () => {
  it('holds every collected item when the lists pass 1 000 rows', async () => {
    const all: Record<string, unknown[]> = {
      user_news_collected: Array.from({ length: 1001 }, (_, i) => ({ news_id: 'n' + i })),
      wallpaper_votes: Array.from({ length: 2000 }, (_, i) => ({ image_id: 'i' + i })),
    };
    const fake = fakeSupabase({
      answer: (c) => {
        const range = chainArgs(c, 'range') as [number, number] | undefined;
        return { data: range ? all[c.target].slice(range[0], range[1] + 1) : [] };
      },
    });
    TestBed.configureTestingModule({
      providers: [
        fake.provider,
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: HqInventoryService, useValue: { items: signal([]) } },
      ],
    });
    const svc = TestBed.inject(SammlungService);
    await svc.load();
    expect(svc.error()).toBeNull();
    expect(svc.news().size).toBe(1001);
    expect(svc.gallery().size).toBe(2000);
  });
});
