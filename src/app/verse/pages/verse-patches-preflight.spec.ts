import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { BetaService } from '../../core/beta.service';
import { NewsService } from '../../news/news.service';
import { VerseApiService } from '../data/verse-api.service';
import { StarTriggerService } from '../starmap/star-trigger.service';
import { VersePatchesComponent } from './verse-patches.component';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
}
function defer<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  return { promise: new Promise<T>((r) => (resolve = r)), resolve };
}

/** The readiness checklist belongs to one patch line of one account: a late answer or an unread one must not cross over. */
describe('VersePatchesComponent pre-flight', () => {
  const digest = signal<unknown>(null);
  const user = signal<{ id: string } | null>(null);
  let prediction: string | null;
  const ptu = (line: string) => ({ patch: { line, status: 'ptu', channels: { ptu: `${line}.0` }, liveAt: null } });
  let reads: Map<string, Deferred<unknown>[]>;
  let save: ReturnType<typeof vi.fn>;

  function setup() {
    reads = new Map();
    save = vi.fn(() => Promise.resolve({ ok: true, data: undefined }));
    digest.set(ptu('9.1'));
    user.set({ id: 'a' });
    prediction = null;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideTranslateService(),
        { provide: BetaService, useValue: { isEnabled: () => signal(true) } },
        { provide: NewsService, useValue: { patchLines: signal([]), feed: signal(null) } },
        { provide: AuthService, useValue: { user } },
        { provide: StarTriggerService, useValue: { earn: vi.fn() } },
        {
          provide: VerseApiService,
          useValue: {
            digest,
            getReadiness: (line: string) => {
              const d = defer<unknown>();
              reads.set(line, [...(reads.get(line) ?? []), d]);
              return d.promise;
            },
            getMyPrediction: () => Promise.resolve({ ok: true, data: prediction ? { predictedLiveDate: prediction } : null }),
            predictionMedian: () => Promise.resolve({ ok: true, data: null }),
            saveReadiness: save,
          },
        },
      ],
    });
    TestBed.overrideComponent(VersePatchesComponent, { set: { template: '', imports: [] } });
    const fixture = TestBed.createComponent(VersePatchesComponent);
    fixture.detectChanges();
    return { fixture, cmp: fixture.componentInstance };
  }
  const settle = () => new Promise((r) => setTimeout(r));

  it('drops a checklist that arrives after the line changed', async () => {
    const { fixture, cmp } = setup();
    digest.set(ptu('9.2'));
    fixture.detectChanges();
    reads.get('9.2')![0].resolve({ ok: true, data: { checklist: { loadout: true } } });
    await settle();
    reads.get('9.1')![0].resolve({ ok: true, data: { checklist: { notes: true, shaders: true } } });
    await settle();
    expect(cmp.checklist()).toEqual({ loadout: true });
  });

  it('a tick before the stored checklist was read keeps the stored ticks', async () => {
    const { cmp } = setup();
    reads.get('9.1')![0].resolve({ ok: false, errorKey: 'errors.network' });
    await settle();
    const done = cmp.toggleStep('notes');
    reads.get('9.1')![1].resolve({ ok: true, data: { checklist: { loadout: true } } });
    await done;
    expect(save).toHaveBeenCalledWith('9.1', { loadout: true, notes: true });
  });

  it('a tick on a checklist that cannot be read saves nothing and says so', async () => {
    const { cmp } = setup();
    const done = cmp.toggleStep('notes');
    reads.get('9.1')!.forEach((d) => d.resolve({ ok: false, errorKey: 'errors.network' }));
    await done;
    expect(save).not.toHaveBeenCalled();
    expect(cmp.readyError()).toBe('errors.network');
  });

  it('a direct switch from A to B empties the pre-flight and saves only the ticks of B', async () => {
    const { fixture, cmp } = setup();
    prediction = '2026-12-31';
    digest.set(ptu('9.2'));
    fixture.detectChanges();
    reads.get('9.2')![0].resolve({ ok: true, data: { checklist: { notes: true, shaders: true } } });
    await settle();
    expect(cmp.myVote()).toBe('2026-12-31');
    prediction = null;
    user.set({ id: 'b' });
    fixture.detectChanges();
    expect(cmp.checklist()).toEqual({});
    expect(cmp.myVote()).toBeNull();
    reads.get('9.2')![1].resolve({ ok: true, data: { checklist: {} } });
    await settle();
    await cmp.toggleStep('loadout');
    expect(save).toHaveBeenCalledExactlyOnceWith('9.2', { loadout: true });
  });

  it('a tick right after the switch reads the checklist of B before it saves', async () => {
    const { cmp } = setup();
    reads.get('9.1')![0].resolve({ ok: true, data: { checklist: { notes: true } } });
    await settle();
    user.set({ id: 'b' }); // the effect has not run yet
    const done = cmp.toggleStep('loadout');
    expect(save).not.toHaveBeenCalled();
    reads.get('9.1')![1].resolve({ ok: true, data: { checklist: { shaders: true } } });
    await done;
    expect(save).toHaveBeenCalledExactlyOnceWith('9.1', { shaders: true, loadout: true });
  });

  it('a refreshed token of the same account keeps the ticks and reads nothing again', async () => {
    const { fixture, cmp } = setup();
    reads.get('9.1')![0].resolve({ ok: true, data: { checklist: { notes: true } } });
    await settle();
    user.set({ id: 'a' });
    fixture.detectChanges();
    expect(reads.get('9.1')!.length).toBe(1);
    expect(cmp.checklist()).toEqual({ notes: true });
  });
});
