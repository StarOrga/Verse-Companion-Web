import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { SocialService } from './social.service';
import { EinsatzCrew, SharedEinsatz } from './social.types';

interface RpcResult { data?: unknown; error?: { message: string } | null }

function setup(results: Record<string, RpcResult> = {}) {
  const rpc = vi.fn().mockName('rpc').mockImplementation(async (fn: string) => {
    const r = results[fn] ?? {};
    return { data: r.data ?? null, error: r.error ?? null };
  });
  const realRpc = vi.fn().mockName('realRpc').mockImplementation(async (fn: string) => {
    const r = results[fn] ?? {};
    return { data: r.data ?? null, error: r.error ?? null };
  });
  TestBed.configureTestingModule({
    providers: [{ provide: SupabaseClientProvider, useValue: { client: { rpc }, realClient: { rpc: realRpc } } }],
  });
  return { rpc, realRpc, svc: TestBed.inject(SocialService) };
}

const crew = (over: Partial<EinsatzCrew> = {}): EinsatzCrew => ({
  slots: [],
  counts: { yes: 0, maybe: 0, no: 0 },
  my_answer: null,
  my_slot: null,
  rsvps: null,
  ...over,
});

describe('SocialService', () => {
  it('loadGroups fills the signal and splits it by kind', async () => {
    const { svc } = setup({
      list_my_friend_groups: {
        data: [
          { id: 'a', kind: 'org', name: 'Wings', created_at: 't', members: [] },
          { id: 'b', kind: 'einsatzgruppe', name: 'Bunker', created_at: 't', members: [] },
        ],
      },
    });
    await svc.loadGroups();
    expect(svc.groups().length).toBe(2);
    expect(svc.orgs().map((g) => g.id)).toEqual(['a']);
    expect(svc.einsatzgruppen().map((g) => g.id)).toEqual(['b']);
    expect(svc.loadErrors()).toEqual({});
  });

  it('a failed load keeps its own error key and keeps the last value', async () => {
    const results: Record<string, RpcResult> = {
      list_online_friends: { data: [{ user_id: 'u1' }] },
    };
    const { svc } = setup(results);
    await svc.loadOnline();
    expect(svc.onlineIds().has('u1')).toBe(true);

    results['list_online_friends'] = { error: { message: 'account_suspended' } };
    await svc.loadOnline();
    expect(svc.loadErrors().online).toBe('social.error.accountSuspended');
    expect(svc.onlineIds().has('u1')).toBe(true);
  });

  it('an unknown failure falls through to the shared translator, never raw text', async () => {
    const { svc } = setup({ list_friend_compare: { error: { message: 'canceling statement due to statement timeout' } } });
    await svc.loadCompare();
    expect(svc.loadErrors().compare).toBe('errors.timeout');
    expect(svc.compare()).toBeNull();
  });

  it('one list loading well never clears the failure of another, only its own next success does', async () => {
    const results: Record<string, RpcResult> = {
      list_einsaetze_shared_with_me: { error: { message: 'boom' } },
      list_my_friend_groups: { data: [] },
      list_friend_compare: { data: { me: {}, friends: [] } },
    };
    const { svc } = setup(results);
    await svc.loadSharedEinsaetze();
    await Promise.all([svc.loadGroups(), svc.loadCompare()]);
    expect(Object.keys(svc.loadErrors())).toEqual(['einsaetze']);
    expect(svc.loadError()).toBeNull(); // comparison and visibility are fine
    results['list_einsaetze_shared_with_me'] = { data: [] };
    await svc.loadSharedEinsaetze();
    expect(svc.loadErrors()).toEqual({});
  });

  it('listShares answers its own failure and leaves the action error alone', async () => {
    const { svc } = setup({ list_friend_shares: { error: { message: 'account_suspended' } } });
    svc.error.set('social.error.groupFull');
    expect(await svc.listShares('einsatz', 'e1')).toEqual({ kind: 'error', key: 'social.error.accountSuspended' });
    expect(svc.error()).toBe('social.error.groupFull');
    expect(svc.busy()).toBe(false);
  });

  it('createInvite stores the live link, revokeInvite clears it', async () => {
    const { svc, rpc } = setup({ create_friend_invite: { data: { token: 't', expires_at: 'e' } } });
    expect((await svc.createInvite())?.token).toBe('t');
    expect(svc.invite()?.token).toBe('t');
    expect(await svc.revokeInvite()).toBe(true);
    expect(rpc).toHaveBeenCalledWith('revoke_friend_invite');
    expect(svc.invite()).toBeNull();
  });

  it('peekInvite goes through the real client and resolves the row or null', async () => {
    const { svc, realRpc, rpc } = setup({ peek_friend_invite: { data: [{ display_handle: 'alpha' }] } });
    expect((await svc.peekInvite('tok'))?.display_handle).toBe('alpha');
    expect(realRpc).toHaveBeenCalledWith('peek_friend_invite', { p_token: 'tok' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('peekInvite separates a dead link from a failed call', async () => {
    const dead = setup({ peek_friend_invite: { data: [] } });
    expect(await dead.svc.peekInvite('tok')).toBeNull();
    expect(dead.svc.error()).toBeNull();
    TestBed.resetTestingModule();
    const failed = setup({ peek_friend_invite: { error: { message: 'canceling statement due to statement timeout' } } });
    expect(await failed.svc.peekInvite('tok')).toBeNull();
    expect(failed.svc.error()).toBe('errors.timeout');
  });

  it('redeemInvite returns the verdict and maps a dead link', async () => {
    const ok = setup({ redeem_friend_invite: { data: { verdict: 'pending', user_id: 'u1', display_name: null, username: 'a' } } });
    expect((await ok.svc.redeemInvite('tok'))?.verdict).toBe('pending');
    TestBed.resetTestingModule();
    const bad = setup({ redeem_friend_invite: { error: { message: 'invite_expired' } } });
    expect(await bad.svc.redeemInvite('tok')).toBeNull();
    expect(bad.svc.error()).toBe('social.error.inviteExpired');
  });

  it('createGroup trims the name and reloads', async () => {
    const { svc, rpc } = setup({ create_friend_group: { data: 'g1' } });
    expect(await svc.createGroup('org', '  Wings ')).toBe('g1');
    expect(rpc).toHaveBeenCalledWith('create_friend_group', { p_kind: 'org', p_name: 'Wings' });
    expect(rpc).toHaveBeenCalledWith('list_my_friend_groups');
  });

  it('setGroupMember passes the membership and does not reload on failure', async () => {
    const { svc, rpc } = setup({ set_friend_group_member: { error: { message: 'not_friends' } } });
    expect(await svc.setGroupMember('g', 'u', true)).toBe(false);
    expect(rpc).toHaveBeenCalledWith('set_friend_group_member', { p_group: 'g', p_member: 'u', p_in: true });
    expect(rpc).not.toHaveBeenCalledWith('list_my_friend_groups');
    expect(svc.error()).toBe('social.error.notFriends');
    expect(svc.busy()).toBe(false);
  });

  describe('visibility switches', () => {
    const on = { hangar: true, flagship: true, presence: true, stats: true, play: false };
    const args = (over: Record<string, boolean> = {}) => ({ p_hangar: true, p_flagship: true, p_presence: true, p_stats: true, ...over });

    /** A server that stores what it is sent; `reject` names the facets whose switch-off fails. */
    function server(reject: string[] = []) {
      let stored = { ...on };
      let release: (() => void)[] = [];
      let inFlight = 0;
      let most = 0;
      const rpc = vi.fn().mockName('rpc').mockImplementation(async (fn: string, a?: Record<string, boolean>) => {
        if (fn === 'get_my_social_visibility') return { data: { general: { ...stored }, overrides: [] }, error: null };
        most = Math.max(most, ++inFlight);
        await new Promise<void>((r) => release.push(r));
        inFlight--;
        if (reject.some((f) => a?.['p_' + f] === false)) return { data: null, error: { message: 'account_suspended' } };
        if (fn === 'set_my_social_visibility') {
          stored = { ...stored, hangar: a!['p_hangar'], flagship: a!['p_flagship'], presence: a!['p_presence'], stats: a!['p_stats'] };
        }
        if (fn === 'set_my_play_visibility') stored = { ...stored, play: a!['p_on'] };
        return { data: null, error: null };
      });
      TestBed.configureTestingModule({
        providers: [{ provide: SupabaseClientProvider, useValue: { client: { rpc }, realClient: { rpc } } }],
      });
      const next = async () => {
        await vi.waitFor(() => expect(release.length).toBe(1));
        release[0]();
        release = [];
      };
      return { svc: TestBed.inject(SocialService), rpc, next, stored: () => stored, most: () => most };
    }

    it('a second switch flipped before the first was saved keeps both', async () => {
      const { svc, rpc, next, stored, most } = server();
      await svc.loadVisibility();
      const first = svc.setVisibility('hangar', false);
      const second = svc.setVisibility('presence', false);
      expect(svc.visibility()?.general).toEqual({ ...on, hangar: false, presence: false });
      await next();
      expect(await first).toBe(true);
      expect(svc.visibility()?.general).toEqual({ ...on, hangar: false, presence: false });
      await next();
      expect(await second).toBe(true);
      expect(rpc).toHaveBeenCalledWith('set_my_social_visibility', args({ p_hangar: false }));
      expect(rpc).toHaveBeenCalledWith('set_my_social_visibility', args({ p_hangar: false, p_presence: false }));
      expect(stored()).toEqual({ ...on, hangar: false, presence: false });
      expect(svc.visibility()?.general).toEqual(stored());
      expect(most()).toBe(1);
      expect(svc.visibilitySaves()).toBe(2);
    });

    it('takes back only the switch that failed and still says so', async () => {
      const { svc, next, stored } = server(['hangar']);
      await svc.loadVisibility();
      const first = svc.setVisibility('hangar', false);
      const second = svc.setVisibility('presence', false);
      await next();
      expect(await first).toBe(false);
      expect(svc.visibility()?.general).toEqual({ ...on, presence: false });
      await next();
      expect(await second).toBe(true);
      expect(stored()).toEqual({ ...on, presence: false });
      expect(svc.visibility()?.general).toEqual({ ...on, presence: false });
      expect(svc.error()).toBe('social.error.accountSuspended');
    });

    it('a read that started before the switch does not turn it back on screen', async () => {
      const { svc, next } = server();
      await svc.loadVisibility();
      const read = svc.loadVisibility();
      const save = svc.setVisibility('stats', false);
      await read;
      expect(svc.visibility()?.general.stats).toBe(false);
      await next();
      await save;
      expect(svc.visibility()?.general.stats).toBe(false);
    });

    it('sends a friend exception with null as inherit', async () => {
      const { svc, rpc } = setup({
        get_my_social_visibility: {
          data: { general: on, overrides: [{ user_id: 'u', display_name: null, username: 'a', hangar: false, flagship: null, presence: null, stats: null, play: true }] },
        },
      });
      await svc.loadVisibility();
      await svc.setFriendVisibility('u', 'stats', true);
      expect(rpc).toHaveBeenCalledWith('set_friend_visibility', {
        p_friend: 'u', p_hangar: false, p_flagship: null, p_presence: null, p_stats: true,
      });
    });

    it('play travels alone through its own calls, even before the settings are loaded', async () => {
      const { svc, rpc } = setup();
      expect(await svc.setFriendVisibility('u', 'play', true)).toBe(true);
      expect(rpc).toHaveBeenCalledWith('set_friend_play_visibility', { p_friend: 'u', p_on: true });
      await svc.setFriendVisibility('u', 'play', null);
      expect(rpc).toHaveBeenCalledWith('set_friend_play_visibility', { p_friend: 'u', p_on: null });
      await svc.setVisibility('play', true);
      expect(rpc).toHaveBeenCalledWith('set_my_play_visibility', { p_on: true });
      expect(await svc.setVisibility('hangar', false)).toBe(false);
      expect(rpc).not.toHaveBeenCalledWith('set_my_social_visibility', expect.anything());
    });
  });

  it('shareEinsatz sends exactly one audience', async () => {
    const { svc, rpc } = setup({ share_einsatz: { data: 'created' } });
    expect(await svc.shareEinsatz('e', { friendId: 'u' })).toBe('created');
    expect(rpc).toHaveBeenCalledWith('share_einsatz', { p_einsatz: 'e', p_friend: 'u', p_group: null });
    await svc.shareEinsatz('e', { groupId: 'g' });
    expect(rpc).toHaveBeenCalledWith('share_einsatz', { p_einsatz: 'e', p_friend: null, p_group: 'g' });
  });

  it('shareLoadoutWithGroup keeps a zero apart from a failure', async () => {
    const { svc } = setup({ share_loadout_with_group: { data: 0 } });
    expect(await svc.shareLoadoutWithGroup('l', 'g')).toBe(0);
    expect(svc.error()).toBeNull();
  });

  it('adoptShipConfig returns what the Holotable link needs', async () => {
    const { svc } = setup({ adopt_friend_ship_config: { data: { configId: 'c', shipClassName: 'RSI_Aurora', existed: false } } });
    expect(await svc.adoptShipConfig('s')).toEqual({ configId: 'c', shipClassName: 'RSI_Aurora', existed: false });
  });

  it('respond updates the open Einsatz card and leaves the others', async () => {
    const answered = crew({ my_answer: 'yes', my_slot: 's1' });
    const { svc, rpc } = setup({ respond_einsatz: { data: answered } });
    svc.sharedEinsaetze.set([
      { einsatz_id: 'e1', crew: crew() } as SharedEinsatz,
      { einsatz_id: 'e2', crew: crew() } as SharedEinsatz,
    ]);
    await svc.respond('e1', 'yes', 's1');
    expect(rpc).toHaveBeenCalledWith('respond_einsatz', { p_einsatz: 'e1', p_answer: 'yes', p_slot: 's1' });
    expect(svc.sharedEinsaetze()[0].crew.my_slot).toBe('s1');
    expect(svc.sharedEinsaetze()[1].crew.my_slot).toBeNull();
  });

  it('respond surfaces a taken slot and changes nothing', async () => {
    const { svc } = setup({ respond_einsatz: { error: { message: 'slot_taken' } } });
    svc.sharedEinsaetze.set([{ einsatz_id: 'e1', crew: crew() } as SharedEinsatz]);
    expect(await svc.respond('e1', 'yes', 's1')).toBeNull();
    expect(svc.error()).toBe('social.error.slotTaken');
    expect(svc.sharedEinsaetze()[0].crew.my_answer).toBeNull();
  });

  describe('another account in the same tab', () => {
    function twoAccounts() {
      const user = signal<{ id: string } | null>({ id: 'a' });
      const pending: { fn: string; resolve: (r: RpcResult) => void }[] = [];
      const rpc = vi.fn().mockName('rpc').mockImplementation(
        (fn: string) => new Promise<RpcResult>((r) => pending.push({ fn, resolve: (v) => r({ data: null, error: null, ...v }) })),
      );
      TestBed.configureTestingModule({
        providers: [
          { provide: AuthService, useValue: { user } },
          { provide: SupabaseClientProvider, useValue: { client: { rpc }, realClient: { rpc } } },
        ],
      });
      return { user, pending, rpc, svc: TestBed.inject(SocialService) };
    }
    const groups = (id: string) => ({ data: [{ id, kind: 'org', name: id, created_at: 't', members: [] }] });

    it('empties every signal, and keeps them on a mere token refresh', async () => {
      const { user, pending, svc } = twoAccounts();
      const load = svc.loadGroups();
      pending[0].resolve(groups('of-a'));
      await load;
      svc.onlineIds.set(new Set(['f']));
      svc.sharedEinsaetze.set([{ einsatz_id: 'e1' } as SharedEinsatz]);
      svc.error.set('errors.generic');
      user.set({ id: 'a' });
      TestBed.tick();
      expect(svc.groups().length).toBe(1);
      user.set({ id: 'b' });
      TestBed.tick();
      expect(svc.groups()).toEqual([]);
      expect(svc.onlineIds().size).toBe(0);
      expect(svc.sharedEinsaetze()).toEqual([]);
      expect(svc.error()).toBeNull();
    });

    it('drops the late answer of the first account and does not join its request', async () => {
      const { user, pending, rpc, svc } = twoAccounts();
      const ofA = svc.loadGroups();
      user.set({ id: 'b' });
      const ofB = svc.loadGroups(); // before any effect ran
      expect(rpc).toHaveBeenCalledTimes(2);
      pending[1].resolve(groups('of-b'));
      await ofB;
      pending[0].resolve(groups('of-a'));
      await ofA;
      TestBed.tick();
      expect(svc.groups().map((g) => g.id)).toEqual(['of-b']);
    });

    it('a switch still waiting never reaches the settings of the next account', async () => {
      const { user, pending, rpc, svc } = twoAccounts();
      const all = { general: { hangar: true, flagship: true, presence: true, stats: true, play: false }, overrides: [] };
      const load = svc.loadVisibility();
      pending[0].resolve({ data: all });
      await load;
      const first = svc.setVisibility('hangar', false);
      const second = svc.setVisibility('play', true);
      await vi.waitFor(() => expect(pending.length).toBe(2));
      user.set({ id: 'b' });
      const ofB = svc.loadVisibility();
      pending[2].resolve({ data: all });
      await ofB;
      pending[1].resolve({ data: null });
      expect(await first).toBe(false);
      expect(await second).toBe(false);
      expect(rpc).not.toHaveBeenCalledWith('set_my_play_visibility', expect.anything());
      expect(svc.visibility()?.general).toEqual(all.general);
    });

    it('a late action of the first account neither reports nor frees the busy state', async () => {
      const { user, pending, svc } = twoAccounts();
      const ofA = svc.createInvite();
      user.set({ id: 'b' });
      const ofB = svc.createInvite();
      pending[0].resolve({ error: { message: 'invite_limit' } });
      expect(await ofA).toBeNull();
      expect(svc.error()).toBeNull();
      expect(svc.busy()).toBe(true);
      pending[1].resolve({ data: { token: 'b', expires_at: 'e' } });
      await ofB;
      expect(svc.invite()?.token).toBe('b');
      expect(svc.busy()).toBe(false);
    });
  });

  describe('friendOverview', () => {
    it('is ok with data', async () => {
      const { svc, rpc } = setup({ friend_overview: { data: { friend: { user_id: 'u' } } } });
      const res = await svc.friendOverview('pilot');
      expect(res.kind).toBe('ok');
      expect(rpc).toHaveBeenCalledWith('friend_overview', { p_friend: 'pilot' });
    });

    it('is missing when the server answers null', async () => {
      const { svc } = setup({ friend_overview: { data: null } });
      expect((await svc.friendOverview('nobody')).kind).toBe('missing');
    });

    it('is an error with a key when the call fails', async () => {
      const { svc } = setup({ friend_overview: { error: { message: 'account_suspended' } } });
      expect(await svc.friendOverview('x')).toEqual({ kind: 'error', key: 'social.error.accountSuspended' });
    });
  });
});
