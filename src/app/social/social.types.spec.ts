import {
  MySocialVisibility,
  SocialStats,
  applyVisibilityChange,
  effectiveVisibility,
  friendPath,
  infoRows,
  inviteLinkFor,
  isEmptyOverride,
  isValidGroupName,
  isValidInviteToken,
  normalizeVisibility,
  socialErrorKey,
} from './social.types';

const stats = (over: Partial<SocialStats> = {}): SocialStats => ({
  ships: 1,
  sets: 2,
  einsaetze_planned: 3,
  einsaetze_done: 4,
  missions_30d: 5,
  kartograph_rank: 0,
  active_days_30: 7,
  desktop_connected: false,
  ...over,
});

describe('social.types', () => {
  it('isValidInviteToken accepts the minted shape and rejects a mangled URL', () => {
    expect(isValidInviteToken('a'.repeat(64))).toBe(true);
    expect(isValidInviteToken('  ' + 'F'.repeat(32) + ' ')).toBe(true);
    expect(isValidInviteToken('short')).toBe(false);
    expect(isValidInviteToken('g'.repeat(64))).toBe(false);
  });

  it('inviteLinkFor builds an absolute URL outside /social', () => {
    expect(inviteLinkFor('abc', 'https://sc.test')).toBe('https://sc.test/invite/abc');
  });

  it('friendPath prefers the handle and falls back to the id', () => {
    expect(friendPath({ user_id: 'u1', username: 'pilot' })).toEqual(['/social', 'pilot']);
    expect(friendPath({ user_id: 'u1', username: null })).toEqual(['/social', 'u1']);
  });

  it('isValidGroupName trims and enforces 1 to 60', () => {
    expect(isValidGroupName(' Wings ')).toBe(true);
    expect(isValidGroupName('   ')).toBe(false);
    expect(isValidGroupName('x'.repeat(60))).toBe(true);
    expect(isValidGroupName('x'.repeat(61))).toBe(false);
  });

  describe('effectiveVisibility', () => {
    const general = { hangar: true, flagship: true, presence: false, stats: true, play: false };

    it('is the general setting without an override', () => {
      expect(effectiveVisibility(general, null)).toEqual(general);
    });

    it('lets a set facet win in both directions and inherits a null one', () => {
      expect(effectiveVisibility(general, { hangar: false, flagship: null, presence: true, stats: null, play: null })).toEqual({
        hangar: false,
        flagship: true,
        presence: true,
        stats: true,
        play: false,
      });
    });
  });

  it('isEmptyOverride is true only when every facet inherits', () => {
    expect(isEmptyOverride({ hangar: null, flagship: null, presence: null, stats: null, play: null })).toBe(true);
    expect(isEmptyOverride({ hangar: false, flagship: null, presence: null, stats: null, play: null })).toBe(false);
    expect(isEmptyOverride({ hangar: null, flagship: null, presence: null, stats: null, play: true })).toBe(false);
  });

  it('infoRows keeps only what earns no points, with a hidden presence as unknown', () => {
    const rows = infoRows(stats({ ships: 9 }), stats({ active_days_30: null }));
    expect(rows.map((r) => r.metric)).toEqual(['ships', 'sets', 'einsaetze_planned', 'active_days_30']);
    expect(rows[0]).toEqual({ metric: 'ships', labelKey: 'social.compare.ships', me: 9, friend: 1 });
    expect(rows[3].friend).toBeNull();
  });

  describe('play facet', () => {
    const old = { hangar: true, flagship: true, presence: true, stats: true };
    const none = { hangar: null, flagship: null, presence: null, stats: null };
    const person = { user_id: 'a', display_name: null, username: 'pilot_a' };

    it('a server without it reads as off and inherit', () => {
      const raw = { general: old, overrides: [{ ...person, ...none, hangar: false }] } as unknown as MySocialVisibility;
      const v = normalizeVisibility(raw);
      expect(v.general.play).toBe(false);
      expect(v.overrides[0].play).toBeNull();
    });

    it('applyVisibilityChange touches one facet and drops an override that says nothing', () => {
      const v: MySocialVisibility = { general: { ...old, play: false }, overrides: [] };
      expect(applyVisibilityChange(v, { facet: 'play', on: true }).general).toEqual({ ...old, play: true });
      const shared = applyVisibilityChange(v, { facet: 'play', on: true, friendId: 'a' });
      expect(shared.general.play).toBe(false);
      expect(shared.overrides).toEqual([{ user_id: 'a', display_name: null, username: null, ...none, play: true }]);
      expect(applyVisibilityChange(shared, { facet: 'play', on: null, friendId: 'a' }).overrides).toEqual([]);
    });
  });

  describe('socialErrorKey', () => {
    it('maps the stable codes', () => {
      expect(socialErrorKey('invite_expired')).toBe('social.error.inviteExpired');
      expect(socialErrorKey('slot_taken')).toBe('social.error.slotTaken');
      expect(socialErrorKey('ship_unavailable')).toBe('social.error.shipUnavailable');
      expect(socialErrorKey('not_friends')).toBe('social.error.notFriends');
      expect(socialErrorKey('not approved')).toBe('social.error.notApproved');
    });

    it('does not confuse the two invite limits', () => {
      expect(socialErrorKey('invite_rate_limited')).toBe('social.error.inviteRateLimited');
      expect(socialErrorKey('invite_limit')).toBe('social.error.inviteLimit');
    });

    it('answers null for anything else, so a timeout stays a timeout', () => {
      expect(socialErrorKey('canceling statement due to statement timeout')).toBeNull();
      expect(socialErrorKey(null)).toBeNull();
    });
  });
});
