import { TestBed } from '@angular/core/testing';
import { chainArgs, fakeSupabase } from '../../testing/fake-supabase';
import { HqLiveStore } from './hq-live.store';

describe('HqLiveStore.fetchEventsOfTypes', () => {
  const events = Array.from({ length: 2300 }, (_, i) => ({ id: `e${i}`, type: 'shop.purchase', at: new Date(2_000_000_000_000 - i * 1000).toISOString(), data: {} }));

  /** Answers like the API: never more than 1000 rows, `shift` new events arrive after each page. */
  function make(shift = 0) {
    let pages = 0;
    const fake = fakeSupabase({
      answer: (call) => {
        const extra = Array.from({ length: shift * pages++ }, (_, i) => ({ ...events[0], id: `new${i}` }));
        const all = [...extra, ...events];
        const limit = chainArgs(call, 'limit')?.[0] as number | undefined;
        const [from, to] = (chainArgs(call, 'range') as [number, number] | undefined) ?? [0, (limit ?? all.length) - 1];
        return { data: all.slice(from, Math.min(to + 1, from + 1000)) };
      },
    });
    TestBed.configureTestingModule({ providers: [fake.provider] });
    return { store: TestBed.inject(HqLiveStore), fake };
  }

  it('reads past the 1000 rows the API answers at once, up to the limit', async () => {
    const { store, fake } = make();
    const got = await store.fetchEventsOfTypes('u1', ['shop.purchase'], '2026-01-01T00:00:00Z', 2000);
    expect(got).toHaveLength(2000);
    expect(got[1999].id).toBe('e1999');
    expect(fake.calls).toHaveLength(2);
  });

  it('counts an event once when new ones move the pages', async () => {
    const { store } = make(1);
    const got = await store.fetchEventsOfTypes('u1', ['shop.purchase'], '2026-01-01T00:00:00Z', 2000);
    expect(new Set(got.map((e) => e.id)).size).toBe(got.length);
  });
});

describe('HqLiveStore.fetchEvents', () => {
  function setup() {
    const fake = fakeSupabase({ answer: () => ({ data: [] }) });
    TestBed.configureTestingModule({ providers: [fake.provider] });
    return { store: TestBed.inject(HqLiveStore), calls: fake.calls };
  }

  it('orders by time and id, so a page border inside one timestamp is stable', async () => {
    const { store, calls } = setup();
    await store.fetchEvents('u1', 100);
    expect(calls[0].chain.filter(([m]) => m === 'order').map(([, a]) => a[0])).toEqual(['at', 'id']);
    expect(chainArgs(calls[0], 'or')).toBeUndefined();
  });

  it('continues after the last row by (time, id), with the id quoted', async () => {
    const { store, calls } = setup();
    await store.fetchEvents('u1', 30, { at: '2026-12-01T10:00:00+00:00', id: 'log,1."a"' });
    expect(chainArgs(calls[0], 'lte')).toEqual(['at', '2026-12-01T10:00:00+00:00']);
    expect(chainArgs(calls[0], 'or')).toEqual([`at.lt."2026-12-01T10:00:00+00:00",id.lt."log,1.\\"a\\""`]);
  });
});
