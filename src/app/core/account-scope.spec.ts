import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminTurnService } from '../admin/feedback/am-ort/admin-turn.service';
import { AuthService } from '../auth/auth.service';
import { ImpersonationService } from '../auth/impersonation.service';
import { ProfileService } from '../auth/profile.service';
import { RoleService } from '../auth/role.service';
import { DesktopConnectionService } from '../desktop/desktop-connection.service';
import { UserFeedbackService } from '../feedback/user-feedback.service';
import { HangarService } from '../hangar/hangar.service';
import { ChannelBuildVotesService } from '../news/channel-build-votes.service';
import { PATCH_READ_PREF_KEY } from '../news/patch-read';
import { PatchReadService } from '../news/patch-read.service';
import { PatchStabilityVotesService } from '../news/patch-stability-votes.service';
import { StarscapeVotesService } from '../starscape/starscape-votes.service';
import { FakeCall, FakeResult, fakeSupabase } from '../testing/fake-supabase';
import { VerseApiService } from '../verse/data/verse-api.service';
import { AccountPrefsService } from './account-prefs.service';
import { accountScope } from './account-scope';
import { AnalyticsService } from './analytics.service';
import { HandoffService } from './handoff/handoff.service';

/** Root services outlive a sign-out. Two people sharing one tab must not meet each other's data (audit 2026-12-26). */
describe('two accounts in one tab', () => {
  type User = { id: string } | null;
  const user = signal<User>(null);
  let answers: Record<string, (call: FakeCall, uid: string | null) => FakeResult | Promise<FakeResult>>;
  let fake: ReturnType<typeof fakeSupabase>;

  /** The answer belongs to whoever asked: the account signed in when the request went out. */
  const answer = (call: FakeCall) => answers[call.target]?.(call, user()?.id ?? null) ?? { data: null };
  const switchTo = (id: string | null) => {
    user.set(id ? { id } : null);
    TestBed.tick();
  };
  const settle = () => new Promise<void>((r) => setTimeout(r));
  /** An answer kept open until `release()`. */
  function held(result: FakeResult) {
    let release!: () => void;
    const promise = new Promise<FakeResult>((r) => (release = () => r(result)));
    return { promise, release };
  }

  beforeEach(() => {
    localStorage.clear();
    user.set({ id: 'a' });
    answers = {};
    fake = fakeSupabase({ answer });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        fake.provider,
        {
          provide: AuthService,
          useValue: { user, realUser: user, ready: () => true, isAuthenticated: () => user() !== null, session: () => null },
        },
        { provide: ImpersonationService, useValue: { viewAs: () => null, activeOrPending: () => false, setActualRole: () => undefined } },
        { provide: AnalyticsService, useValue: { track: () => undefined } },
      ],
    });
    vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('clears when an account is left, not on the first sign-in or a token refresh', () => {
    user.set(null);
    const clear = vi.fn();
    TestBed.runInInjectionContext(() => accountScope(clear));
    switchTo('a');
    switchTo('a');
    expect(clear).not.toHaveBeenCalled();
    switchTo(null);
    expect(clear).toHaveBeenCalledTimes(1);
    switchTo('a');
    switchTo('b');
    expect(clear).toHaveBeenCalledTimes(2);
  });

  it('does not wipe what a request loads before the effect ran', () => {
    const clear = vi.fn();
    const scope = TestBed.runInInjectionContext(() => accountScope(clear));
    TestBed.tick();
    const ofA = scope.capture();
    user.set({ id: 'b' });
    const ofB = scope.capture();
    expect(clear).toHaveBeenCalledTimes(1);
    TestBed.tick();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(ofA()).toBe(false);
    expect(ofB()).toBe(true);
  });

  describe('hangar', () => {
    const ship = (uid: string) => ({ id: `ship-${uid}`, user_id: uid, ship_class_name: `hull_${uid}`, status: 'owned', pinned_rank: null });
    beforeEach(() => {
      answers['hangar_ships'] = (_c, uid) => ({ data: [ship(uid ?? 'nobody')] });
      answers['hangar_role_loadouts'] = (_c, uid) => ({ data: [{ id: `set-${uid}`, name: 'Recon', role: 'fps', items: [] }] });
      answers['profiles'] = (_c, uid) => ({ data: { flagship_ship_class: `hull_${uid}` } });
    });

    it('is empty after a sign-out, so the next account loads its own', async () => {
      const svc = TestBed.inject(HangarService);
      await svc.loadAll();
      expect(svc.ships().map((s) => s.id)).toEqual(['ship-a']);
      switchTo(null);
      expect(svc.ships()).toEqual([]);
      expect(svc.roleLoadouts()).toEqual([]);
      expect(svc.flagshipClassName()).toBeNull();
    });

    it('drops an answer that arrives after the switch and does not hand it to the next account', async () => {
      const late = held({ data: [ship('a')] });
      answers['hangar_ships'] = (_c, uid) => (uid === 'a' ? late.promise : { data: [ship('b')] });
      const svc = TestBed.inject(HangarService);
      const first = svc.loadAll();
      await settle();
      switchTo('b');
      await svc.loadAll();
      expect(svc.ships().map((s) => s.id)).toEqual(['ship-b']);
      late.release();
      await first;
      expect(svc.ships().map((s) => s.id)).toEqual(['ship-b']);
      expect(svc.flagshipClassName()).toBe('hull_b');
      expect(svc.loading()).toBe(false);
    });
  });

  it('patch notes: marks of one account are neither shown to nor stored for the next', async () => {
    answers['profiles'] = () => ({ data: { ui_prefs: {} } });
    const writes = () => fake.calls.filter((c) => c.target === 'set_ui_pref').map((c) => c.args as { pref_key: string; pref_value: string });
    const svc = TestBed.inject(PatchReadService);
    TestBed.tick();
    await settle();
    svc.markRead('live', [100, 200]);
    expect(svc.isRead('live', 200)).toBe(true);

    switchTo('b');
    expect(svc.state()).toBeNull(); // not known yet, instead of A's
    await settle();
    expect(svc.state()).toEqual({});
    svc.markRead('ptu', [50]);
    expect(writes().at(-1)?.pref_key).toBe(PATCH_READ_PREF_KEY);
    expect(Object.keys(JSON.parse(writes().at(-1)!.pref_value) as object)).toEqual(['ptu']);
  });

  it('account prefs: a direct switch shows none until the own ones are read', async () => {
    answers['profiles'] = (_c, uid) => ({ data: { ui_prefs: { who: uid } } });
    const svc = TestBed.inject(AccountPrefsService);
    TestBed.tick();
    await settle();
    expect(svc.prefs()).toEqual({ who: 'a' });
    switchTo('b');
    expect(svc.prefs()).toBeNull();
    await settle();
    expect(svc.prefs()).toEqual({ who: 'b' });
  });

  it('star map: explorer and seen marks go, a late explorer answer is dropped', async () => {
    answers['verse_explorer_state'] = () => ({ data: { stars: [], suns: [], streak: 3 } });
    answers['verse_seen'] = () => ({ data: [{ item_key: 'x' }] });
    const svc = TestBed.inject(VerseApiService);
    await svc.loadExplorer();
    await svc.loadSeen();
    expect(svc.explorer()).not.toBeNull();
    expect(svc.seen().has('x')).toBe(true);
    switchTo(null);
    expect(svc.explorer()).toBeNull();
    expect(svc.explorerState()).toBe('idle');
    expect(svc.seen().size).toBe(0);

    switchTo('a');
    const late = held({ data: { stars: [], suns: [], streak: 3 } });
    answers['verse_explorer_state'] = () => late.promise;
    const run = svc.loadExplorer();
    await settle();
    switchTo('b');
    late.release();
    await run;
    expect(svc.explorer()).toBeNull();
    expect(svc.explorerState()).toBe('idle');
  });

  it('role: a switch forgets the role at once, also when the new read fails', async () => {
    answers['profiles'] = (_c, uid) => (uid === 'a' ? { data: { role: 'admin', is_approved: true } } : { error: { message: 'down' } });
    const svc = TestBed.inject(RoleService);
    TestBed.tick();
    await settle();
    expect(svc.realRole()).toBe('admin');
    switchTo('b');
    expect(svc.loaded()).toBe(false);
    expect(svc.realRole()).toBeNull();
    // Each first-load retry starts its delay only after the read before it: no fixed sleep covers both.
    await vi.waitFor(() => expect(svc.identityUnknown()).toBe(true), { timeout: 10_000 });
    expect(svc.approved()).toBe(false);
    expect(svc.realRole()).toBeNull();
  });

  it('profile: a late name of the account that left is dropped', async () => {
    const late = held({ data: { username: 'Alice' } });
    answers['profiles'] = (_c, uid) => (uid === 'a' ? late.promise : { data: { username: 'Bob' } });
    const svc = TestBed.inject(ProfileService);
    TestBed.tick();
    switchTo('b');
    await settle();
    late.release();
    await settle();
    expect(svc.username()).toBe('Bob');
  });

  it('own votes go with the account, public counts stay', async () => {
    answers['starscape_vote_state'] = () => ({ data: [{ image_id: 'i', votes: 4, voted: true }] });
    answers['patch_stability_vote_state'] = () => ({ data: [{}] });
    answers['patch_channel_build_vote_state'] = () => ({ data: [] });
    const gallery = TestBed.inject(StarscapeVotesService);
    const patch = TestBed.inject(PatchStabilityVotesService);
    const builds = TestBed.inject(ChannelBuildVotesService);
    await gallery.syncCounts(['i']);
    await patch.load('4.4');
    await builds.load();
    expect(gallery.hasVoted('i')).toBe(true);

    switchTo('b');
    expect(gallery.hasVoted('i')).toBe(false);
    expect(gallery.countFor('i')).toBe(4);
    expect(patch.aggregate()).toBeNull();
    expect(builds.builds()).toBeNull();
    // "Already loaded" no longer holds: the next account asks for its own.
    const before = fake.calls.length;
    patch.ensure('4.4');
    builds.ensure();
    await settle();
    expect(fake.calls.slice(before).map((c) => c.target)).toEqual(['patch_stability_vote_state', 'patch_channel_build_vote_state']);
  });

  it('own feedback, the admin board and desktop check-ins go with the account', async () => {
    answers['my_feedback'] = () => ({ data: [{ id: 't1', author_status: 'question' }] });
    answers['feedback_author_messages'] = () => ({ data: [] });
    answers['feedback_read_state'] = () => ({ data: [] });
    answers['my_desktop_connections'] = () => ({ data: [{ product: 'starscape', last_seen_at: '2026-01-01T00:00:00Z' }] });
    const feedback = TestBed.inject(UserFeedbackService);
    const desktop = TestBed.inject(DesktopConnectionService);
    const board = TestBed.inject(AdminTurnService);
    await feedback.refresh();
    await desktop.refresh();
    board.loaded.set(true);
    expect(feedback.openQuestions()).toBe(1);
    expect(desktop.for('starscape')).not.toBeNull();

    switchTo('b');
    expect(feedback.topics()).toEqual([]);
    expect(feedback.loaded()).toBe(false);
    expect(desktop.connections()).toEqual([]);
    expect(board.loaded()).toBe(false);
  });

  it('an open phone sign-in code is dropped with the account that asked for it', async () => {
    answers['handoff-create'] = () => ({ data: { id: 'h', code: 'c', expires_at: '2099-01-01T00:00:00Z' } });
    const svc = TestBed.inject(HandoffService);
    await svc.create('/codex');
    expect(svc.current()?.code).toBe('c');
    switchTo(null);
    expect(svc.current()).toBeNull();
    expect(svc.status()).toBe('idle');
  });
});
