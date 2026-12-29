import { TestBed } from '@angular/core/testing';
import { fakeSupabase, type FakeCall } from '../../../testing/fake-supabase';
import { PatchTeaserService } from './briefing-patch-teaser.service';

describe('PatchTeaserService', () => {
  let down: boolean;
  let reads: string[];
  let svc: PatchTeaserService;

  beforeEach(() => {
    vi.useFakeTimers();
    down = true;
    reads = [];
    const sb = fakeSupabase({
      answer: (call: FakeCall) => {
        reads.push(call.target);
        if (down) return { error: { message: 'Failed to fetch' } };
        return call.target === 'patch_teasers'
          ? { data: [{ version: '9.1.0', title_de: 'Neue Welten', title_en: 'New worlds' }] }
          : { data: [{ patch_line: '9.1', notes_slug: 'star-citizen-alpha-9-1-0-live-release-notes' }] };
      },
    });
    TestBed.configureTestingModule({ providers: [sb.provider] });
    svc = TestBed.inject(PatchTeaserService);
  });
  afterEach(() => vi.useRealTimers());

  it('reads the teasers and the LIVE version again by itself after a failure, then never again', async () => {
    await Promise.all([svc.load(), svc.loadLive()]);
    expect(svc.teasers()).toEqual({});
    down = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(svc.teasers()).toEqual({ '9.1.0': { de: 'Neue Welten', en: 'New worlds' } });
    expect(svc.liveVersion()).toBe('9.1.0');
    const sent = reads.length;
    await vi.advanceTimersByTimeAsync(3_600_000);
    await svc.load();
    expect(reads.length).toBe(sent);
  });

  it('reads again at once when the briefing opens again, without a second read from the waiting one', async () => {
    await svc.load();
    down = false;
    await svc.load();
    expect(svc.teasers()['9.1.0'].de).toBe('Neue Welten');
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(reads.length).toBe(2);
  });

  it('gives up after a few tries while the backend stays down', async () => {
    await svc.load();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(reads.length).toBe(4);
  });
});
