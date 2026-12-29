import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import en from '../../../public/i18n/en.json';
import { AnalyticsService } from '../core/analytics.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { duelMetric, hiddenDuel, workedDuel } from './social-duel.testing';
import { SocialDuelComponent } from './social-duel.component';
import { FriendDuel } from './social-duel.types';

type Answer = FriendDuel | null | Error;

/** Real English texts: most states here are told apart by what they say. */
async function setup(duel: (friend: string) => Answer | Promise<Answer>, fail: string[] = []) {
  const rpc = vi.fn().mockName('rpc').mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
    if (fail.includes(fn)) return { data: null, error: { message: 'not_friends' } };
    if (fn !== 'friend_duel') return { data: null, error: null };
    const a = await duel(String(args?.['p_friend']));
    return a instanceof Error ? { data: null, error: { message: a.message } } : { data: a, error: null };
  });
  const client = { rpc };
  const track = vi.fn().mockName('track');
  const confirm = vi.fn().mockName('confirm').mockResolvedValue(true);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: '**', children: [] }]),
      provideTranslateService({ fallbackLang: 'en' }),
      { provide: SupabaseClientProvider, useValue: { client, realClient: client } },
      { provide: AnalyticsService, useValue: { track } },
      { provide: ScConfirmService, useValue: { confirm } },
    ],
  });
  const translate = TestBed.inject(TranslateService);
  translate.setTranslation('en', en);
  translate.use('en');
  const fixture = TestBed.createComponent(SocialDuelComponent);
  fixture.componentRef.setInput('friendId', 'a');
  fixture.componentRef.setInput('name', 'Kira');
  await settle(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement, rpc, track, confirm };
}

async function settle(fixture: ComponentFixture<unknown>) {
  for (let i = 0; i < 3; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
  }
  fixture.detectChanges();
}

const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const button = (el: HTMLElement, label: string) =>
  Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => text(b).includes(label));
const duelCalls = (rpc: ReturnType<typeof vi.fn>) => rpc.mock.calls.filter(([fn]) => fn === 'friend_duel').length;

describe('SocialDuelComponent', () => {
  it('shows the worked example: 11 : 9, the leader in words, five categories', async () => {
    const { el, track } = await setup(() => workedDuel());
    expect(text(el.querySelector('.tally'))).toBe('You11:9Kira');
    expect(text(el.querySelector('.verdict'))).toBe('You are ahead10 of 10 values compared · last 30 days');
    const cats = Array.from(el.querySelectorAll('.cat .pts')).map(text);
    expect(cats).toEqual(['2 : 2', '1 : 3', '3 : 1', '3 : 1', '2 : 2']);
    expect(el.querySelector('.tally .score.behind')?.textContent).toBe('9');
    expect(track).toHaveBeenCalledExactlyOnceWith('social:duel_view', { surface: 'social', state: 'scored' });
  });

  it('folds a category out to its values, bars and points', async () => {
    const { fixture, el } = await setup(() => workedDuel());
    const cat = button(el, 'Trade and industry')!;
    expect(cat.getAttribute('aria-expanded')).toBe('false');
    cat.click();
    await settle(fixture);
    expect(cat.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('#' + cat.getAttribute('aria-controls'))).not.toBeNull();
    const [sales, refinery] = Array.from(el.querySelectorAll('.metric'));
    expect(text(sales.querySelector('.pts'))).toBe('1 : 1');
    expect(sales.querySelector('.behind')).toBeNull();
    expect(refinery.querySelector('.val.me')?.classList).toContain('behind');
    expect(refinery.querySelectorAll('.bar i').length).toBe(2);
    expect(text(el.querySelectorAll('.metrics .sc-sr-only')[1])).toBe('Refinery jobs: you 6, Kira 9. Points: you 0, Kira 2.');
  });

  it('a hidden value says so, keeps its points and draws nothing that gives it away', async () => {
    const { fixture, el } = await setup(() => hiddenDuel());
    expect(text(el.querySelector('.tally'))).toBe('You11:9Kira');
    expect(text(el)).toContain('Kira does not show you every number.');
    button(el, 'Trade and industry')!.click();
    await settle(fixture);
    const refinery = el.querySelectorAll('.metric')[1];
    expect(text(refinery.querySelector('.val.fr'))).toBe('not shared');
    expect(text(refinery.querySelector('.pts'))).toBe('0 : 2');
    expect(refinery.querySelector('.bar')).toBeNull();
  });

  it('tells no data, too little data and a hidden value apart, without points', async () => {
    const { fixture, el } = await setup(() => workedDuel({
      categories: [{
        key: 'contracts', me: 0, friend: 0, scored: 0, metrics: [
          duelMetric('contracts_completed', { me: null, friend: 3, status: 'no_data', me_points: 0 }),
          duelMetric('success_rate', { me: 50, friend: 90, status: 'below_minimum', me_points: 0 }),
          duelMetric('refinery', { me: 4, friend: null, friend_hidden: true, status: 'not_comparable', me_points: 0 }),
        ],
      }],
    }));
    button(el, 'Contracts')!.click();
    await settle(fixture);
    expect(Array.from(el.querySelectorAll('.metric .status')).map(text)).toEqual(['no data', 'not scored yet', 'not comparable']);
    expect(el.querySelector('.metric .pts')).toBeNull();
    expect(el.querySelector('.cat .pts')).toBeNull();
  });

  it('shows no score below three compared values', async () => {
    const { el, track } = await setup(() => workedDuel({ scored: 2, me: null, friend: null }));
    expect(el.querySelector('.tally')).toBeNull();
    expect(text(el)).toContain('Not enough comparable values yet');
    expect(text(el)).toContain('2 of 10 values compared');
    expect(track).toHaveBeenCalledWith('social:duel_view', { surface: 'social', state: 'few' });
  });

  it('calls an equal total level and marks no weaker side', async () => {
    const { el } = await setup(() => workedDuel({ me: 10, friend: 10 }));
    expect(text(el.querySelector('.verdict strong'))).toBe('Level');
    expect(el.querySelector('.tally .behind, .tally .lead')).toBeNull();
  });

  it('says whose switch turned the duel off, and leads to mine', async () => {
    const mine = await setup(() => ({ status: 'off', off_by_me: true }));
    expect(text(mine.el)).toContain('You do not show Kira your comparison numbers');
    button(mine.el, 'What friends see')!.click();
    await settle(mine.fixture);
    expect(mine.fixture.componentInstance.visibilityOpen()).toBe(true);
    expect(document.querySelector('sc-social-visibility-dialog')).not.toBeNull();
    TestBed.resetTestingModule();
    const theirs = await setup(() => ({ status: 'off', off_by_me: false }));
    expect(text(theirs.el)).toContain('Kira does not show you comparison numbers');
    expect(theirs.el.querySelector('button')).toBeNull();
  });

  it('a failed load is an error with retry, never a 0 : 0 duel', async () => {
    let broken = true;
    const { fixture, el, track } = await setup(() => (broken ? new Error('boom') : workedDuel()));
    expect(el.querySelector('.load-error')).not.toBeNull();
    expect(el.querySelector('.tally, .cats')).toBeNull();
    expect(track).not.toHaveBeenCalled();
    broken = false;
    el.querySelector<HTMLButtonElement>('.load-error button')!.click();
    await settle(fixture);
    expect(text(el.querySelector('.tally'))).toContain('11:9');
  });

  it('null from the server is no duel, not an error', async () => {
    const { el } = await setup(() => null);
    expect(text(el)).toContain('This duel is not available right now.');
    expect(el.querySelector('.load-error')).toBeNull();
  });

  it('drops the late answer for a friend picked before', async () => {
    const release: Record<string, (d: FriendDuel) => void> = {};
    const { fixture, el } = await setup((id) => new Promise<FriendDuel>((r) => (release[id] = r)));
    fixture.componentRef.setInput('friendId', 'b');
    fixture.componentRef.setInput('name', 'Noah');
    fixture.detectChanges();
    await vi.waitFor(() => expect(release['b']).toBeDefined());
    release['b'](workedDuel({ me: 4, friend: 6 }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(text(el.querySelector('.tally'))).toBe('You4:6Noah'); });
    release['a'](workedDuel());
    await settle(fixture);
    expect(text(el.querySelector('.tally'))).toBe('You4:6Noah');
  });

  describe('sharing my play values', () => {
    const notShared = () => hiddenDuel({ me_shares_play: false });

    it('turns them on for this friend only, after a yes, and reads the duel again', async () => {
      const { fixture, el, rpc, confirm } = await setup(notShared);
      button(el, 'Show Kira my play values')!.click();
      await settle(fixture);
      expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ params: { name: 'Kira' } }));
      expect(rpc).toHaveBeenCalledWith('set_friend_play_visibility', { p_friend: 'a', p_on: true });
      expect(rpc.mock.calls.map(([fn]) => fn)).not.toContain('set_my_play_visibility');
      await vi.waitFor(() => expect(duelCalls(rpc)).toBe(2));
    });

    it('does nothing on a no', async () => {
      const { fixture, el, rpc, confirm } = await setup(notShared);
      confirm.mockResolvedValue(false);
      button(el, 'Show Kira my play values')!.click();
      await settle(fixture);
      expect(rpc.mock.calls.map(([fn]) => fn)).toEqual(['friend_duel']);
    });

    it('says when it failed and keeps the offer', async () => {
      const { fixture, el } = await setup(notShared, ['set_friend_play_visibility']);
      button(el, 'Show Kira my play values')!.click();
      await settle(fixture);
      expect(el.querySelector('.load-error')).not.toBeNull();
      expect(button(el, 'Show Kira my play values')).toBeDefined();
    });

    it('invites to share back when the friend already does, and offers nothing once I share', async () => {
      const back = await setup(() => hiddenDuel({ me_shares_play: false, friend_shares_play: true }));
      expect(text(back.el)).toContain('Show yours too');
      TestBed.resetTestingModule();
      const both = await setup(() => workedDuel());
      expect(button(both.el, 'my play values')).toBeUndefined();
    });
  });

  it('points to the app when my play data is missing, and says when it is young', async () => {
    const none = await setup(() => workedDuel({ me_live: false }));
    expect(none.el.querySelector('a[href="/apps"]')).not.toBeNull();
    TestBed.resetTestingModule();
    const young = await setup(() => workedDuel({ me_recent: true }));
    expect(young.el.querySelector('a[href="/apps"]')).toBeNull();
    expect(text(young.el)).toContain('only started recently');
  });

  it('explains the points on demand', async () => {
    const { fixture, el } = await setup(() => workedDuel());
    const rules = button(el, 'How are the points counted?')!;
    expect(rules.getAttribute('aria-expanded')).toBe('false');
    rules.click();
    await settle(fixture);
    expect(rules.getAttribute('aria-expanded')).toBe('true');
    expect(text(el.querySelector('.rules ul'))).toContain('The last 30 full days count');
  });

  it('fits a phone without scrolling sideways', async () => {
    const { fixture, el } = await setup(() => hiddenDuel({ me_shares_play: false, me_live: false }));
    fixture.componentRef.setInput('name', 'Captain_Extraordinarily_Long_Name');
    el.style.display = 'block';
    el.style.width = '320px';
    for (const c of Array.from(el.querySelectorAll<HTMLButtonElement>('.cat'))) c.click();
    await settle(fixture);
    expect(el.querySelectorAll('.metric').length).toBe(10);
    expect(el.scrollWidth).toBeLessThanOrEqual(320);
  });
});
