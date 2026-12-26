import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { workedDuel } from './social-duel.testing';
import { SocialCompareComponent } from './social-compare.component';
import { SocialFriendComponent } from './social-friend.component';
import { SocialGroupsComponent } from './social-groups.component';
import { SocialInviteBoxComponent } from './social-invite-box.component';
import { SocialInviteLandingComponent } from './social-invite-landing.component';
import { SocialVisibilityDialogComponent } from './social-visibility-dialog.component';
import { SOCIAL_NOTICE_KEY, SocialComponent } from './social.component';
import { SocialStats } from './social.types';

type Handler = (args?: Record<string, unknown>) => unknown;

const stats = (over: Partial<SocialStats> = {}): SocialStats => ({
  ships: 3, sets: 1, einsaetze_planned: 0, einsaetze_done: 2, missions_30d: 4, kartograph_rank: 1, active_days_30: 5, desktop_connected: false,
  ...over,
});

function setup(handlers: Record<string, Handler>, extra: unknown[] = []) {
  const rpc = vi.fn().mockName('rpc').mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
    const h = handlers[fn];
    if (!h) return { data: fn === 'list_my_friend_edges' ? [] : null, error: null };
    try {
      return { data: h(args), error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  });
  const client = { rpc };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideTranslateService({}),
      { provide: ItemPathService, useValue: fakeItemPath() },
      { provide: SupabaseClientProvider, useValue: { client, realClient: client } },
      ...(extra as never[]),
    ],
  });
  return rpc;
}

async function mount<T>(type: new () => T) {
  const fixture = TestBed.createComponent(type);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
};

const TOKEN = 'a'.repeat(64);

describe('SocialComponent notice', () => {
  beforeEach(() => localStorage.removeItem(SOCIAL_NOTICE_KEY));
  afterEach(() => localStorage.removeItem(SOCIAL_NOTICE_KEY));

  const allOn = { general: { hangar: true, flagship: true, presence: true, stats: true }, overrides: [] };

  it('shows the one-time notice for untouched defaults and remembers the dismissal', async () => {
    setup({ get_my_social_visibility: () => allOn });
    const { fixture, el } = await mount(SocialComponent);
    expect(el.querySelector('.notice')).not.toBeNull();
    el.querySelectorAll<HTMLButtonElement>('.notice button')[1].click();
    await settle(fixture);
    expect(el.querySelector('.notice')).toBeNull();
    expect(localStorage.getItem(SOCIAL_NOTICE_KEY)).toBe('1');
  });

  it('shows no notice once a switch was changed', async () => {
    setup({ get_my_social_visibility: () => ({ ...allOn, general: { ...allOn.general, hangar: false } }) });
    const { el } = await mount(SocialComponent);
    expect(el.querySelector('.notice')).toBeNull();
  });

  it('sharing the play values, which start off, does not count as a changed default', async () => {
    const override = { user_id: 'a', display_name: null, username: 'pilot_a', hangar: null, flagship: null, presence: null, stats: null, play: true };
    setup({ get_my_social_visibility: () => ({ general: { ...allOn.general, play: true }, overrides: [override] }) });
    expect((await mount(SocialComponent)).el.querySelector('.notice')).not.toBeNull();
    TestBed.resetTestingModule();
    setup({ get_my_social_visibility: () => ({ ...allOn, overrides: [{ ...override, hangar: false }] }) });
    expect((await mount(SocialComponent)).el.querySelector('.notice')).toBeNull();
  });

  it('opens the visibility popup from the notice button', async () => {
    setup({ get_my_social_visibility: () => allOn });
    const { fixture, el } = await mount(SocialComponent);
    el.querySelectorAll<HTMLButtonElement>('.notice button')[0].click();
    await settle(fixture);
    expect(el.querySelector('sc-social-visibility-dialog [role=dialog]')).not.toBeNull();
  });
});

describe('SocialGroupsComponent', () => {
  it('shows its own failed load although other lists loaded, and no empty state next to it', async () => {
    setup({ list_my_friend_groups: () => { throw new Error('boom'); }, list_friend_compare: () => ({ me: stats(), friends: [] }) });
    const { fixture, el } = await mount(SocialGroupsComponent);
    await fixture.componentInstance.social.loadCompare();
    await settle(fixture);
    expect(el.querySelector('.load-error button')).not.toBeNull();
    expect(el.textContent).not.toContain('social.groups.empty');
  });
});

describe('a failed load and its own retry', () => {
  const boom = () => { throw new Error('boom'); };

  it('the duel card shows its own failure only, and its retry clears it', async () => {
    const handlers: Record<string, Handler> = { list_friend_compare: boom, get_my_social_visibility: boom };
    setup(handlers);
    const { fixture, el } = await mount(SocialCompareComponent);
    await fixture.componentInstance.social.loadVisibility();
    handlers['list_friend_compare'] = () => ({ me: stats(), friends: [] });
    el.querySelector<HTMLButtonElement>('.load-error button')!.click();
    await settle(fixture);
    expect(el.querySelector('.load-error')).toBeNull();
    expect(el.textContent).toContain('social.comparePanel.noFriends');
  });

  it('the visibility popup does not show the failure of the comparison', async () => {
    setup({ list_friend_compare: boom, get_my_social_visibility: () => ({ general: { hangar: true, flagship: true, presence: true, stats: true }, overrides: [] }) });
    const { fixture, el } = await mount(SocialVisibilityDialogComponent);
    await fixture.componentInstance.social.loadCompare();
    await settle(fixture);
    expect(el.querySelector('.flash.error')).toBeNull();
  });
});

describe('Social pages after an account switch in the same tab', () => {
  const user = signal<{ id: string } | null>({ id: 'a' });
  const auth = { provide: AuthService, useValue: { user, realUser: user } };
  beforeEach(() => user.set({ id: 'a' }));

  it('/social is built anew: the lists and the half-typed text of the first account are gone', async () => {
    const group = (name: string) => ({ id: name, kind: 'org', name, created_at: '', members: [] });
    setup({ list_my_friend_groups: () => [group(user()?.id === 'a' ? 'Group of A' : 'Group of B')] }, [auth]);
    const { fixture, el } = await mount(SocialComponent);
    expect(el.textContent).toContain('Group of A');
    const input = () => el.querySelector('sc-social-groups input') as HTMLInputElement;
    input().value = 'typed by A';
    input().dispatchEvent(new Event('input'));
    user.set({ id: 'b' });
    await settle(fixture);
    await settle(fixture);
    expect(el.textContent).not.toContain('Group of A');
    expect(el.textContent).toContain('Group of B');
    expect(input().value).toBe('');
  });

  it('the friend page asks again and never shows the late answer for the first account', async () => {
    const pending: ((v: unknown) => void)[] = [];
    const rpc = vi.fn().mockName('rpc').mockImplementation(
      () => new Promise((resolve) => pending.push((data) => resolve({ data, error: null }))),
    );
    setup({}, [
      auth,
      { provide: SupabaseClientProvider, useValue: { client: { rpc }, realClient: { rpc } } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ who: 'x' }) }, paramMap: of(convertToParamMap({ who: 'x' })) } },
    ]);
    const fixture = TestBed.createComponent(SocialFriendComponent);
    fixture.detectChanges();
    user.set({ id: 'b' });
    fixture.detectChanges();
    expect(pending.length).toBe(2);
    pending[1](null);
    await settle(fixture);
    pending[0]({ friend: { user_id: 'f', display_name: 'Of A', username: 'x' } });
    await fixture.whenStable();
    expect(fixture.componentInstance.view().kind).toBe('missing');
  });
});

describe('SocialInviteBoxComponent', () => {
  it('shows the invite link and renews it as revoke then create', async () => {
    const rpc = setup({
      my_friend_invite: () => [{ token: TOKEN, expires_at: '2026-11-12T00:00:00Z' }],
    });
    const { fixture, el } = await mount(SocialInviteBoxComponent);
    expect((el.querySelector('.link-row input') as HTMLInputElement).value).toContain('/invite/' + TOKEN);
    Array.from(el.querySelectorAll<HTMLButtonElement>('.actions button'))[0].click();
    await settle(fixture);
    expect(rpc).toHaveBeenCalledWith('revoke_friend_invite');
    expect(rpc).toHaveBeenCalledWith('create_friend_invite');
  });

  it('keeps the exact-username lookup and validates before enabling it', async () => {
    setup({});
    const { fixture, el } = await mount(SocialInviteBoxComponent);
    const input = el.querySelector('form input') as HTMLInputElement;
    const submit = el.querySelector('form button[type=submit]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    input.value = 'pilot_ok';
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(submit.disabled).toBe(false);
  });
});

describe('SocialGroupsComponent', () => {
  const friend = (id: string) => ({ user_id: id, display_name: null, username: 'pilot_' + id });

  it('lists groups and toggles a friend into several of them', async () => {
    const rpc = setup({
      list_my_friend_groups: () => [
        { id: 'g1', kind: 'org', name: 'Orgy', created_at: '', members: [] },
        { id: 'g2', kind: 'einsatzgruppe', name: 'Raid', created_at: '', members: [friend('a')] },
      ],
      list_my_friend_edges: () => [
        { kind: 'friend', request_id: null, user_id: 'a', display_name: null, username: 'pilot_a', since: '2026-09-01T10:00:00Z' },
      ],
    });
    const { fixture, el } = await mount(SocialGroupsComponent);
    // friends are only loaded by the page; load them here
    await TestBed.inject((await import('./friends.service')).FriendsService).load();
    await settle(fixture);
    const chips = Array.from(el.querySelectorAll<HTMLButtonElement>('.chip'));
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    chips[0].click();
    await settle(fixture);
    expect(rpc).toHaveBeenCalledWith('set_friend_group_member', { p_group: 'g1', p_member: 'a', p_in: true });
  });

  it('says in words that groups are private and what joining grants', async () => {
    setup({ list_my_friend_groups: () => [] });
    const { el } = await mount(SocialGroupsComponent);
    expect(el.textContent).toContain('social.groups.privateNote');
    expect(el.textContent).toContain('social.groups.shareNote');
    expect(el.textContent).toContain('social.groups.empty');
  });

  it('a failed load renders the error state with retry, never the empty state', async () => {
    setup({ list_my_friend_groups: () => { throw new Error('boom'); } });
    const { el } = await mount(SocialGroupsComponent);
    expect(el.querySelector('.load-error')).not.toBeNull();
    expect(el.textContent).not.toContain('social.groups.empty');
  });
});

describe('SocialCompareComponent', () => {
  const friend = (id: string, over: Partial<SocialStats> | null = {}) => ({
    user_id: id, display_name: null, username: 'pilot_' + id, stats: over && stats(over),
  });

  it('shows the duel with the first friend and the plain numbers below, without a verdict on them', async () => {
    const rpc = setup({
      list_friend_compare: () => ({ me: stats({ ships: 1200 }), friends: [friend('a', { ships: 9, active_days_30: null }), friend('b')] }),
      friend_duel: () => workedDuel(),
    });
    const { el } = await mount(SocialCompareComponent);
    expect(rpc).toHaveBeenCalledWith('friend_duel', { p_friend: 'a' });
    expect(el.querySelector('.tally')).not.toBeNull();
    const rows = Array.from(el.querySelectorAll('.also dd')).map((d) => d.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows.length).toBe(5);
    expect(rows[0]).toMatch(/^1.?200 \/ 9$/);
    expect(rows[3]).toBe('5 / social.comparePanel.hidden');
    expect(el.querySelector('.also .behind')).toBeNull();
  });

  it('leaves the plain numbers out when the friend hides them', async () => {
    setup({
      list_friend_compare: () => ({ me: stats(), friends: [friend('a', null)] }),
      friend_duel: () => ({ status: 'off', off_by_me: false }),
    });
    const { el } = await mount(SocialCompareComponent);
    expect(el.textContent).toContain('social.duel.off.byFriend');
    expect(el.querySelector('.also')).toBeNull();
  });

  it('asks for no duel without friends', async () => {
    const rpc = setup({ list_friend_compare: () => ({ me: stats(), friends: [] }) });
    const { el } = await mount(SocialCompareComponent);
    expect(el.textContent).toContain('social.comparePanel.noFriends');
    expect(rpc).not.toHaveBeenCalledWith('friend_duel', expect.anything());
  });
});

describe('SocialVisibilityDialogComponent', () => {
  const vis = {
    general: { hangar: true, flagship: true, presence: true, stats: true },
    overrides: [{ user_id: 'a', display_name: null, username: 'pilot_a', hangar: false, flagship: null, presence: null, stats: null }],
  };

  it('saves an old switch with the four old facets, never with play', async () => {
    const rpc = setup({ get_my_social_visibility: () => vis });
    const { fixture, el } = await mount(SocialVisibilityDialogComponent);
    el.querySelectorAll<HTMLButtonElement>('button.switch')[2].click();
    await settle(fixture);
    expect(rpc).toHaveBeenCalledWith('set_my_social_visibility', {
      p_hangar: true, p_flagship: true, p_presence: false, p_stats: true,
    });
  });

  it('shows the play switch off when the server does not know it, and saves it on its own', async () => {
    const rpc = setup({ get_my_social_visibility: () => vis });
    const { fixture, el } = await mount(SocialVisibilityDialogComponent);
    const play = el.querySelectorAll<HTMLButtonElement>('button.switch')[4];
    expect(play.getAttribute('aria-checked')).toBe('false');
    expect(el.textContent).toContain('social.visibility.duelNote');
    play.click();
    await settle(fixture);
    expect(rpc).toHaveBeenCalledWith('set_my_play_visibility', { p_on: true });
    expect(rpc).not.toHaveBeenCalledWith('set_my_social_visibility', expect.anything());
  });
});

describe('SocialFriendComponent', () => {
  const overview = {
    friend: { user_id: 'a', display_name: null, username: 'pilot_a', since: '2026-09-01T10:00:00Z', flagship_ship_class: 'ANVL_Carrack', online: true },
    from_friend: { loadouts: [{ share_id: 's', loadout_id: 'l', name: 'Mining set', role: 'mining', shared_at: '' }], einsaetze: [], ship_configs: [] },
    from_me: { loadouts: [], einsaetze: [], ship_configs: [] },
    my_groups: [],
    hangar: [{ ship_class_name: 'ANVL_Carrack', custom_name: null, status: 'wishlist', pinned_rank: 1 }],
    compare: { me: stats(), friend: stats({ ships: 7 }) },
  };

  const route = (who: string) => ({ provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ who }) }, paramMap: of(convertToParamMap({ who })) } });

  it('renders what is shared both ways, the hangar with its status and the comparison', async () => {
    const rpc = setup({ friend_overview: () => overview }, [route('pilot_a')]);
    const { el } = await mount(SocialFriendComponent);
    expect(rpc).toHaveBeenCalledWith('friend_overview', { p_friend: 'pilot_a' });
    expect(el.textContent).toContain('Mining set');
    expect(el.textContent).toContain('social.friendPage.wishlist');
    expect(el.querySelector('#social-compare')).not.toBeNull();
  });

  it('every hangar row and shared variant carries the tertiary item path of its ship', async () => {
    const withCfg = { ...overview, from_friend: { ...overview.from_friend, ship_configs: [{ share_id: 'c', config_id: 'k', name: 'Cargo', role: 'cargo', ship_class_name: 'ANVL_Carrack' }] } };
    setup({ friend_overview: () => withCfg }, [route('pilot_a')]);
    const { el } = await mount(SocialFriendComponent);
    expect(el.querySelectorAll('.ships sc-item-path').length).toBe(1);
    expect(el.querySelectorAll('.shared sc-item-path').length).toBeGreaterThan(0);
  });

  it('shows the duel with this friend from their id, and links the hangar', async () => {
    const rpc = setup({ friend_overview: () => overview, friend_duel: () => workedDuel() }, [route('pilot_a')]);
    const { el } = await mount(SocialFriendComponent);
    expect(rpc).toHaveBeenCalledWith('friend_duel', { p_friend: 'a' });
    expect(rpc).not.toHaveBeenCalledWith('list_friend_compare');
    expect(Array.from(el.querySelectorAll('#social-compare .score')).map((x) => x.textContent)).toEqual(['11', '9']);
    expect(el.querySelector('.ships a.ship-link')?.getAttribute('href')).toBe('/codex/ship/ANVL_Carrack');
  });

  it('one shared card with a single empty state when nothing is shared either way', async () => {
    setup({ friend_overview: () => ({ ...overview, from_friend: { loadouts: [], einsaetze: [], ship_configs: [] } }) }, [route('pilot_a')]);
    const { el } = await mount(SocialFriendComponent);
    expect(el.textContent).toContain('social.friendPage.sharedNone');
    expect(el.textContent).not.toContain('social.friendPage.nothingSharedByMe');
  });

  it('a hidden hangar is said to be hidden, not empty', async () => {
    setup({ friend_overview: () => ({ ...overview, hangar: null }) }, [route('pilot_a')]);
    const { el } = await mount(SocialFriendComponent);
    expect(el.textContent).toContain('social.friendPage.hangarHidden');
    expect(el.textContent).not.toContain('social.friendPage.hangarEmpty');
  });

  it('a report from the friend page carries the chosen category, not a fixed one', async () => {
    const rpc = setup({ friend_overview: () => overview, report_user: () => 'created' }, [route('pilot_a')]);
    const { fixture, el } = await mount(SocialFriendComponent);
    const page = fixture.componentInstance;
    page.reportOpen.set(true);
    page.setCategory('harassment');
    page.reportReason.set('  insults  ');
    fixture.detectChanges();
    expect(el.querySelector('.report-card')).not.toBeNull();
    await page.submitReport();
    expect(rpc).toHaveBeenCalledWith('report_user', expect.objectContaining({ category: 'harassment', reason: 'insults' }));
    expect(page.reportOpen()).toBe(false);
  });

  it.each([['created', 'friends.flash.reported'], ['duplicate', 'friends.flash.reportDuplicate']])(
    'a report answered with "%s" says so', async (answer, key) => {
      setup({ friend_overview: () => overview, report_user: () => answer }, [route('pilot_a')]);
      const { fixture, el } = await mount(SocialFriendComponent);
      fixture.componentInstance.openReport();
      fixture.componentInstance.reportReason.set('spam');
      await settle(fixture);
      await fixture.componentInstance.submitReport();
      await settle(fixture);
      expect(el.querySelector('.report-card')).toBeNull();
      expect(el.querySelector('[role=status]')?.textContent).toContain(key);
    });

  it('null from the server is the not-found state', async () => {
    setup({ friend_overview: () => null }, [route('nobody')]);
    const { el } = await mount(SocialFriendComponent);
    expect(el.textContent).toContain('social.friendPage.missing');
  });

  it('a failed call is an error state with retry', async () => {
    setup({ friend_overview: () => { throw new Error('boom'); } }, [route('pilot_a')]);
    const { el } = await mount(SocialFriendComponent);
    expect(el.querySelector('.load-error button')).not.toBeNull();
  });
});

describe('SocialInviteLandingComponent', () => {
  const route = (token: string) => ({ provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token }) } } });
  const auth = (signedIn: boolean) => ({ provide: AuthService, useValue: { user: () => (signedIn ? { id: 'me' } : null), isAuthenticated: () => signedIn, whenReady: async () => undefined } });

  it('a signed-out visitor gets a sign-in step that returns to the invite', async () => {
    setup({ peek_friend_invite: () => [{ display_handle: 'pilot_a' }] }, [route(TOKEN), auth(false)]);
    const { el } = await mount(SocialInviteLandingComponent);
    const a = el.querySelector<HTMLAnchorElement>('a[href^="/login"]');
    expect(a?.getAttribute('href')).toContain('redirect=%2Finvite%2F' + TOKEN);
  });

  it('a signed-in visitor redeems with one press and gets the friend page link when already friends', async () => {
    const rpc = setup({
      peek_friend_invite: () => [{ display_handle: 'pilot_a' }],
      redeem_friend_invite: () => ({ verdict: 'accepted', user_id: 'a', display_name: null, username: 'pilot_a' }),
    }, [route(TOKEN), auth(true)]);
    const { fixture, el } = await mount(SocialInviteLandingComponent);
    el.querySelector<HTMLButtonElement>('button.sc-action--primary')?.click();
    await settle(fixture);
    expect(rpc).toHaveBeenCalledWith('redeem_friend_invite', { p_token: TOKEN });
    expect(el.querySelector('a[href="/social/pilot_a"]')).not.toBeNull();
  });

  it('a dead link, and a malformed token, render the same dead state', async () => {
    setup({ peek_friend_invite: () => [] }, [route(TOKEN), auth(false)]);
    const { el } = await mount(SocialInviteLandingComponent);
    expect(el.textContent).toContain('social.inviteLanding.dead');
    TestBed.resetTestingModule();
    setup({}, [route('zz'), auth(false)]);
    const again = await mount(SocialInviteLandingComponent);
    expect(again.el.textContent).toContain('social.inviteLanding.dead');
  });
});
