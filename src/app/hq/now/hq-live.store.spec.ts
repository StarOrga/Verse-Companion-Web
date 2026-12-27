import { TestBed } from '@angular/core/testing';
import { chainArgs, fakeSupabase } from '../../testing/fake-supabase';
import { HqLiveStore } from './hq-live.store';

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
