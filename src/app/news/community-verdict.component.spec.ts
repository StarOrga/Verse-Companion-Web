import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { LocaleService } from '../core/locale/locale.service';
import { CommunityVerdictComponent } from './community-verdict.component';
import { communityCorrection, type VoteAggregate } from './patch-stability';
import { CastResult, PatchStabilityVotesService } from './patch-stability-votes.service';

const AGG: VoteAggregate = {
  wStabil: 22, wWackelig: 43, wInstabil: 21, sumW: 86, sumW2: 86, votes: 87, ownVerdict: null, ownNextChangeAt: null,
};
const FEW: VoteAggregate = { ...AGG, wStabil: 3, wWackelig: 6, wInstabil: 3, sumW: 12, sumW2: 12, votes: 12 };

const EN = {
  errors: { retry: 'Retry', generic: 'Something went wrong' },
  stability: {
    word: { stabil: 'Stable', wackelig: 'Shaky', instabil: 'Unstable' },
    vote: {
      title: 'Community verdict', loading: 'Loading', tooFew: 'Not enough votes ({{n}} of {{min}})', tooFewSub: 'collecting',
      applied: 'Applied {{c}} ({{n}} votes, range {{hw}})', split: 'Split', splitSub: 'differs', confirmed: 'Confirmed', confirmedSub: 'in range',
      sum: '{{n}} votes, {{c}}', yours: 'your verdict', ask: 'How is {{line}} running for you?', mine: 'Your verdict:',
      changeFrom: 'changeable from {{time}}', hint: { stabil: 'a', wackelig: 'b', instabil: 'c' },
      tooSoon: 'Wait {{h}} h', rules: 'rules', rulesBuild: 'build rules {{n}}', dailyCap: 'Cap {{n}} reached', buildClosed: 'Build closed', signedOut: 'Sign in to vote.', signIn: 'Sign in',
    },
  },
};

describe('CommunityVerdictComponent', () => {
  const agg = signal<VoteAggregate | null>(AGG);
  const error = signal<string | null>(null);
  const user = signal<{ id: string } | null>({ id: 'u1' });
  const saving = signal(false);
  let castResult: CastResult = 'ok';
  const calls = { cast: [] as string[], load: 0 };

  const votes = {
    line: signal('4.3'),
    aggregate: agg.asReadonly(),
    error: error.asReadonly(),
    saving: saving.asReadonly(),
    own: () => ({ verdict: agg()?.ownVerdict ?? null, nextChangeAt: agg()?.ownNextChangeAt ?? null }),
    correctionFor: (s: number) => (agg() ? communityCorrection(s, agg() as VoteAggregate) : null),
    ensure: vi.fn(),
    load: async () => { calls.load++; },
    castVote: async (_line: string, w: string) => { calls.cast.push(w); return castResult; },
  };

  beforeEach(() => {
    agg.set(AGG);
    error.set(null);
    user.set({ id: 'u1' });
    castResult = 'ok';
    calls.cast = [];
    calls.load = 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService({}),
        { provide: PatchStabilityVotesService, useValue: votes },
        { provide: AuthService, useValue: { user } },
        { provide: LocaleService, useValue: { intlLocale: () => 'en' } },
      ],
    });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', EN);
    t.use('en');
  });

  function render(stability = 64) {
    const fixture = TestBed.createComponent(CommunityVerdictComponent);
    fixture.componentRef.setInput('line', '4.3');
    fixture.componentRef.setInput('stability', stability);
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, fixture };
  }

  // Button order is per account; the specs address them in scale order (stabil, wackelig, instabil).
  const SCALE = ['stabil', 'wackelig', 'instabil'];
  const buttons = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLButtonElement>('.vb'))
    .sort((x, y) => SCALE.indexOf(x.dataset['word']!) - SCALE.indexOf(y.dataset['word']!));

  it('asks for the votes again when the account changes', () => {
    votes.ensure.mockClear();
    render();
    expect(votes.ensure).toHaveBeenCalledTimes(1);
    user.set({ id: 'u2' });
    TestBed.tick();
    expect(votes.ensure).toHaveBeenCalledTimes(2);
  });

  it('open: the distribution and the one-line question show together, with no reveal step', () => {
    const { el } = render();
    expect(el.querySelector('.bar')).not.toBeNull();
    expect(el.querySelector('.ask')!.textContent).toContain('How is');
    expect(el.querySelector('.lnk')).toBeNull();
    expect(buttons(el).map((b) => b.querySelector('b')!.textContent)).toEqual(['Stable', 'Shaky', 'Unstable']);
  });

  it('casts a vote through the service when a button is pressed', async () => {
    const { el, fixture } = render();
    buttons(el)[1].click();
    await fixture.whenStable();
    expect(calls.cast).toEqual(['wackelig']);
  });

  it('after the vote: own verdict, change lock time, own entry marked, correction visible', () => {
    agg.set({ ...AGG, ownVerdict: 'wackelig', ownNextChangeAt: new Date(Date.now() + 5 * 3_600_000).toISOString() });
    const { el } = render(80);
    expect(el.querySelector('.mine')!.textContent).toContain('Shaky');
    expect(el.querySelector('.mine')!.textContent).toContain('changeable from');
    expect(el.querySelector('.bar')).not.toBeNull();
    expect(el.querySelector('.legend li.own')!.textContent).toContain('your verdict');
    expect(buttons(el).map((b) => b.disabled)).toEqual([true, true, true]);
    expect(buttons(el)[1].getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.line')!.textContent).toContain('Applied');
  });

  it('after the lock the verdict can be changed', () => {
    agg.set({ ...AGG, ownVerdict: 'wackelig', ownNextChangeAt: new Date(Date.now() - 1000).toISOString() });
    const { el } = render(64);
    expect(buttons(el).map((b) => b.disabled)).toEqual([false, true, false]);
  });

  it('a DB refusal (too soon) shows the wait notice', async () => {
    castResult = 'too-soon';
    const { el, fixture } = render();
    buttons(el)[0].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.notice')!.textContent).toContain('Wait 12 h');
  });

  it('too few votes: no distribution, no correction', () => {
    agg.set(FEW);
    const { el } = render();
    expect(el.querySelector('.bar')).toBeNull();
    expect(el.textContent).toContain('Not enough votes (12 of 25)');
  });

  it('below 10 counted votes the RPC withholds the split: the raw count stands in', () => {
    agg.set({ ...AGG, wStabil: 0, wWackelig: 0, wInstabil: 0, sumW: 0, sumW2: 0, votes: 7 });
    const { el } = render();
    expect(el.querySelector('.bar')).toBeNull();
    expect(el.textContent).toContain('Not enough votes (7 of 25)');
  });

  it('signed out: the result shows normally with a sign-in hint instead of vote buttons', () => {
    user.set(null);
    const { el } = render();
    expect(buttons(el).length).toBe(0);
    expect(el.querySelector('.signin a')!.getAttribute('href')).toContain('/login');
    expect(el.querySelector('.bar')).not.toBeNull();
  });

  it('a failed load is an error state with retry, never an empty one', () => {
    agg.set(null);
    error.set('errors.generic');
    const { el } = render();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('.state button')!.click();
    expect(calls.load).toBe(1);
  });

  describe('with a build source (#885)', () => {
    const buildAgg = signal<VoteAggregate | null>(FEW);
    const buildCasts: string[] = [];
    let buildResult: CastResult = 'ok';
    const source = {
      aggregate: buildAgg.asReadonly(),
      error: signal<string | null>(null).asReadonly(),
      saving: signal(false).asReadonly(),
      own: () => ({ verdict: buildAgg()?.ownVerdict ?? null, nextChangeAt: buildAgg()?.ownNextChangeAt ?? null }),
      correctionFor: (s: number) => (buildAgg() ? communityCorrection(s, buildAgg() as VoteAggregate) : null),
      retry: () => undefined,
      cast: async (w: string) => { buildCasts.push(w); return buildResult; },
    };

    function renderBuild() {
      const fixture = TestBed.createComponent(CommunityVerdictComponent);
      fixture.componentRef.setInput('line', '4.4.0 PTU');
      fixture.componentRef.setInput('stability', 70);
      fixture.componentRef.setInput('source', source);
      fixture.detectChanges();
      return { el: fixture.nativeElement as HTMLElement, fixture };
    }

    beforeEach(() => {
      buildAgg.set(FEW);
      buildCasts.length = 0;
      buildResult = 'ok';
    });

    it('reads and writes the build, never the LIVE line', async () => {
      const { el, fixture } = renderBuild();
      expect(el.textContent).toContain('How is 4.4.0 PTU running for you?');
      expect(el.textContent).toContain('build rules 3');
      buttons(el)[2].click();
      await fixture.whenStable();
      expect(buildCasts).toEqual(['instabil']);
      expect(calls.cast).toEqual([]);
    });

    it('the daily cap and a closed build show their notice', async () => {
      buildResult = 'daily-cap';
      const { el, fixture } = renderBuild();
      buttons(el)[0].click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el.querySelector('.notice')!.textContent).toContain('Cap 3 reached');
      buildResult = 'closed';
      buttons(el)[1].click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el.querySelector('.notice')!.textContent).toContain('Build closed');
    });
  });
});
