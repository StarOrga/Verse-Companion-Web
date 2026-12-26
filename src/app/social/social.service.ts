import { Injectable, computed, inject, signal, Injector } from '@angular/core';
import { AnalyticsService } from '../core/analytics.service';
import { toErrorKey } from '../core/describe-error';
import { SupabaseClientProvider } from '../core/supabase.client';
import { accountScope } from './account-scope';
import { FriendDuel, FriendDuelResult } from './social-duel.types';
import {
  AdoptedLoadout,
  AdoptedShipConfig,
  EinsatzCrew,
  FriendGroup,
  FriendGroupKind,
  FriendInvite,
  FriendOverview,
  FriendOverviewResult,
  FriendShareKind,
  FriendShareRow,
  InviteRedeemResult,
  LoadResult,
  MySocialVisibility,
  RsvpAnswer,
  ShareAudience,
  ShareVerdict,
  SharedEinsatz,
  SharedShipConfig,
  SlotDraft,
  SocialCompare,
  SocialLoad,
  VisibilityChange,
  VisibilityFacet,
  applyVisibilityChange,
  normalizeVisibility,
  overrideFor,
  socialErrorKey,
} from './social.types';

/**
 * The social area (migration 20261105120000): invites, groups, visibility,
 * Einsatz and ship-variant shares, crew slots, comparison, friend page.
 * Friend requests and the graph stay in FriendsService, set shares in
 * LoadoutShareService.
 *
 * Every call is an RPC pinned to `auth.uid()` server-side; the tables have no
 * policy at all. `error` is the last failed action, `loadErrors` the failure of
 * each list (which renders an error state with retry, never the empty state).
 * Both hold an i18n KEY, never a message.
 *
 * Everything here belongs to one account: a change of the signed-in user
 * empties it, and an answer that arrives for the previous account is dropped.
 */
@Injectable({ providedIn: 'root' })
export class SocialService {
  private readonly injector = inject(Injector);
  private readonly analytics = inject(AnalyticsService);
  /** Resolved on first use: holding this service (every HQ page does) creates no Supabase client. */
  private get sb(): SupabaseClientProvider {
    return this.injector.get(SupabaseClientProvider);
  }

  private readonly account = accountScope(() => this.reset());

  readonly invite = signal<FriendInvite | null>(null);
  readonly groups = signal<FriendGroup[]>([]);
  readonly visibility = signal<MySocialVisibility | null>(null);
  readonly onlineIds = signal<ReadonlySet<string>>(new Set());
  readonly sharedEinsaetze = signal<SharedEinsatz[]>([]);
  readonly sharedShipConfigs = signal<SharedShipConfig[]>([]);
  readonly compare = signal<SocialCompare | null>(null);

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** One entry per list, cleared only by that list's own next success. */
  readonly loadErrors = signal<Partial<Record<SocialLoad, string>>>({});
  /** Comparison and visibility only: the two screens that do not read {@link loadErrors} yet. */
  readonly loadError = computed(() => this.loadErrors().compare ?? this.loadErrors().visibility ?? null);

  readonly orgs = computed(() => this.groups().filter((g) => g.kind === 'org'));
  readonly einsatzgruppen = computed(() => this.groups().filter((g) => g.kind === 'einsatzgruppe'));

  private reset(): void {
    this.groupsInFlight = null;
    this.invite.set(null);
    this.groups.set([]);
    this.visibility.set(null);
    this.onlineIds.set(new Set());
    this.sharedEinsaetze.set([]);
    this.sharedShipConfigs.set([]);
    this.compare.set(null);
    this.busy.set(false);
    this.error.set(null);
    this.loadErrors.set({});
    this.pendingVisibility = [];
    this.savedVisibility = null;
    this.visibilityQueue = Promise.resolve();
    this.visibilityWrites++;
  }

  // --- Loads ---------------------------------------------------------------

  async loadInvite(): Promise<void> {
    const rows = await this.load<FriendInvite[]>('invite', 'my_friend_invite');
    if (rows) this.invite.set(rows[0] ?? null);
  }

  private groupsInFlight: Promise<void> | null = null;

  /** Single-flight: several share entries on one page ask at once and share the one request. */
  loadGroups(): Promise<void> {
    this.account.now(); // a request of the previous account is not joined
    if (this.groupsInFlight) return this.groupsInFlight;
    const run: Promise<void> = this.load<FriendGroup[]>('groups', 'list_my_friend_groups')
      .then((rows) => {
        if (rows) this.groups.set(rows);
      })
      .finally(() => {
        if (this.groupsInFlight === run) this.groupsInFlight = null;
      });
    this.groupsInFlight = run;
    return run;
  }

  async loadVisibility(): Promise<void> {
    this.account.now(); // an account switch noticed here counts as a write
    const writes = this.visibilityWrites;
    const data = await this.load<MySocialVisibility>('visibility', 'get_my_social_visibility');
    // A switch flipped meanwhile: this answer is older, and the last save reads again.
    if (data && writes === this.visibilityWrites) this.visibility.set(normalizeVisibility(data));
  }

  async loadOnline(): Promise<void> {
    const rows = await this.load<{ user_id: string }[]>('online', 'list_online_friends');
    if (rows) this.onlineIds.set(new Set(rows.map((r) => r.user_id)));
  }

  async loadSharedEinsaetze(): Promise<void> {
    const rows = await this.load<SharedEinsatz[]>('einsaetze', 'list_einsaetze_shared_with_me');
    if (rows) this.sharedEinsaetze.set(rows);
  }

  async loadSharedShipConfigs(): Promise<void> {
    const rows = await this.load<SharedShipConfig[]>('shipConfigs', 'list_ship_configs_shared_with_me');
    if (rows) this.sharedShipConfigs.set(rows);
  }

  async loadCompare(): Promise<void> {
    const data = await this.load<SocialCompare>('compare', 'list_friend_compare');
    if (data) this.compare.set(data);
  }

  /** The friend page's data. Accepts a handle or a user id. */
  async friendOverview(handleOrId: string): Promise<FriendOverviewResult> {
    try {
      const data = await this.call<FriendOverview | null>('friend_overview', { p_friend: handleOrId });
      return data ? { kind: 'ok', data } : { kind: 'missing' };
    } catch (e) {
      return { kind: 'error', key: this.keyOf('friend_overview', e) };
    }
  }

  /** The scored duel with one friend (#1414). `missing` = no friend any more, or an unavailable account. */
  async friendDuel(friendId: string): Promise<FriendDuelResult> {
    try {
      const data = await this.call<FriendDuel | null>('friend_duel', { p_friend: friendId });
      return data ? { kind: 'ok', data } : { kind: 'missing' };
    } catch (e) {
      return { kind: 'error', key: this.keyOf('friend_duel', e) };
    }
  }

  // --- Invites -------------------------------------------------------------

  /** Mints the link or returns the live one. The RPC is idempotent. */
  async createInvite(): Promise<FriendInvite | null> {
    const invite = await this.act<FriendInvite | null>('create_friend_invite', undefined, null);
    if (invite) {
      this.invite.set(invite);
      this.analytics.track('social:invite_create');
    }
    return invite;
  }

  async revokeInvite(): Promise<boolean> {
    const ok = await this.done('revoke_friend_invite');
    if (ok) this.invite.set(null);
    return ok;
  }

  /**
   * The signed-out read of the invite page. `realClient`, like
   * LoadoutShareService.getShared: it must not depend on an admin preview.
   * Null for every kind of dead link alike. Null on a failed call too, with
   * `error` set, so the caller can tell the two apart.
   */
  async peekInvite(token: string): Promise<{ display_handle: string | null } | null> {
    this.account.now(); // a sign-in noticed only later would clear the error below
    this.error.set(null);
    try {
      const { data, error } = await this.sb.realClient.rpc('peek_friend_invite' as never, { p_token: token } as never);
      if (error) throw error;
      const rows = (data ?? []) as unknown as { display_handle: string | null }[];
      return rows[0] ?? null;
    } catch (e) {
      this.error.set(this.keyOf('peek_friend_invite', e));
      return null;
    }
  }

  async redeemInvite(token: string): Promise<InviteRedeemResult | null> {
    const res = await this.act<InviteRedeemResult | null>('redeem_friend_invite', { p_token: token }, null);
    if (res) this.analytics.track('social:invite_accept');
    return res;
  }

  // --- Groups --------------------------------------------------------------

  async createGroup(kind: FriendGroupKind, name: string): Promise<string | null> {
    const id = await this.act<string | null>('create_friend_group', { p_kind: kind, p_name: name.trim() }, null);
    if (id) await this.loadGroups();
    return id;
  }

  async renameGroup(groupId: string, name: string): Promise<boolean> {
    const ok = await this.done('rename_friend_group', { p_group: groupId, p_name: name.trim() });
    if (ok) await this.loadGroups();
    return ok;
  }

  async deleteGroup(groupId: string): Promise<boolean> {
    const ok = await this.done('delete_friend_group', { p_group: groupId });
    if (ok) await this.loadGroups();
    return ok;
  }

  async setGroupMember(groupId: string, memberId: string, inGroup: boolean): Promise<boolean> {
    const ok = await this.done('set_friend_group_member', { p_group: groupId, p_member: memberId, p_in: inGroup });
    if (ok) await this.loadGroups();
    return ok;
  }

  // --- Visibility ----------------------------------------------------------

  /** Counts saved switches, so what depends on them (the duel) knows when to read again. */
  readonly visibilitySaves = signal(0);
  /** What the server holds, without the switches still on their way. */
  private savedVisibility: MySocialVisibility | null = null;
  private pendingVisibility: VisibilityChange[] = [];
  private visibilityQueue: Promise<unknown> = Promise.resolve();
  /** Grows with every switch: a read that started earlier is older than the screen. */
  private visibilityWrites = 0;
  private visibilityFailure: string | null = null;

  setVisibility(facet: VisibilityFacet, on: boolean): Promise<boolean> {
    return this.saveVisibility({ facet, on });
  }

  /** `null` inherits the general setting; all null removes the override. */
  setFriendVisibility(friendId: string, facet: VisibilityFacet, on: boolean | null): Promise<boolean> {
    return this.saveVisibility({ facet, on, friendId });
  }

  /**
   * Shows the switch at once and saves one after the other. The four old facets
   * travel together in one call, so each call is built from what the server
   * confirmed last; built from the screen or in parallel, it would send the
   * value of a neighbouring switch that is out of date.
   */
  private saveVisibility(change: VisibilityChange): Promise<boolean> {
    const account = this.account.now();
    if (this.pendingVisibility.length === 0) {
      this.savedVisibility = this.visibility();
      this.visibilityFailure = null;
    }
    this.visibilityWrites++;
    this.pendingVisibility.push(change);
    this.showPendingVisibility();
    const run = this.visibilityQueue.then(() => this.sendVisibility(change, account));
    this.visibilityQueue = run;
    return run;
  }

  private async sendVisibility(change: VisibilityChange, account: string | null): Promise<boolean> {
    // The account changed while the switch waited: it must never reach the next account's settings.
    if (!this.account.still(account)) return false;
    const request = visibilityRequest(this.savedVisibility, change);
    const ok = request !== null && (await this.done(request.fn, request.args));
    if (!this.account.still(account)) return false;
    this.pendingVisibility.shift();
    if (ok) {
      if (this.savedVisibility) this.savedVisibility = applyVisibilityChange(this.savedVisibility, change);
      this.visibilitySaves.update((n) => n + 1);
    } else {
      this.visibilityFailure = this.error() ?? 'errors.generic';
    }
    this.showPendingVisibility();
    if (this.pendingVisibility.length === 0) {
      // A later switch that saved must not hide that an earlier one did not.
      this.error.set(this.visibilityFailure);
      await this.loadVisibility();
    }
    return ok;
  }

  private showPendingVisibility(): void {
    // Null on screen = not loaded, or the account changed: nothing to bring back.
    if (this.savedVisibility && this.visibility()) {
      this.visibility.set(this.pendingVisibility.reduce(applyVisibilityChange, this.savedVisibility));
    }
  }

  // --- Shares --------------------------------------------------------------

  async shareEinsatz(einsatzId: string, to: ShareAudience): Promise<ShareVerdict | null> {
    const verdict = await this.shareEinsatzRaw(einsatzId, to);
    if (verdict) this.analytics.track('social:share_create', { kind: 'einsatz' });
    return verdict;
  }

  private async shareEinsatzRaw(einsatzId: string, to: ShareAudience): Promise<ShareVerdict | null> {
    if ('teamId' in to) {
      return this.act<ShareVerdict | null>('share_einsatz_with_group', { p_einsatz: einsatzId, p_group: to.teamId }, null);
    }
    return this.act<ShareVerdict | null>('share_einsatz', { p_einsatz: einsatzId, ...audienceArgs(to) }, null);
  }

  /**
   * Invites a friend into one of the caller's Einsatz as the shared goal: the
   * friend gets read access (the share) and can then answer and take a crew
   * slot. The single entry point, so a group audience later is one more case
   * of {@link ShareAudience}, not a second path.
   */
  async inviteToEinsatz(einsatzId: string, to: ShareAudience): Promise<ShareVerdict | null> {
    return this.shareEinsatz(einsatzId, to);
  }

  async shareShipConfig(configId: string, to: Exclude<ShareAudience, { teamId: string }>): Promise<ShareVerdict | null> {
    const verdict = await this.act<ShareVerdict | null>('share_ship_config', { p_config: configId, ...audienceArgs(to) }, null);
    if (verdict) this.analytics.track('social:share_create', { kind: 'ship_config' });
    return verdict;
  }

  /** Fans out to the group's current friends now. Later members do not get the set. Null on failure. */
  async shareLoadoutWithGroup(loadoutId: string, groupId: string): Promise<number | null> {
    const n = await this.act<number | null>('share_loadout_with_group', { p_loadout: loadoutId, p_group: groupId }, null);
    if (n !== null) this.analytics.track('social:share_create', { kind: 'loadout' });
    return n;
  }

  /** The audience of one Einsatz or ship variant, owner view. */
  listShares(kind: FriendShareKind, subjectId: string): Promise<LoadResult<FriendShareRow[]>> {
    return this.read<FriendShareRow[]>('list_friend_shares', { p_kind: kind, p_subject: subjectId });
  }

  async revokeShare(shareId: string, kind: FriendShareKind): Promise<boolean> {
    const ok = await this.done('revoke_friend_share', { p_share: shareId });
    if (ok) this.analytics.track('social:share_revoke', { kind });
    return ok;
  }

  // --- Adopt ---------------------------------------------------------------

  /** `shareId` = `SharedWithMeRow.share_id`. The caller reloads HangarService. */
  async adoptLoadout(shareId: string): Promise<AdoptedLoadout | null> {
    return this.act<AdoptedLoadout | null>('adopt_friend_loadout', { p_share: shareId }, null);
  }

  /** `shareId` = `SharedShipConfig.share_id`. The caller reloads HangarService before opening it. */
  async adoptShipConfig(shareId: string): Promise<AdoptedShipConfig | null> {
    return this.act<AdoptedShipConfig | null>('adopt_friend_ship_config', { p_share: shareId }, null);
  }

  // --- Crew ----------------------------------------------------------------

  /** For a friend who lost access the failure is `einsatzNotFound`. */
  crew(einsatzId: string): Promise<LoadResult<EinsatzCrew>> {
    return this.read<EinsatzCrew>('get_einsatz_crew', { p_einsatz: einsatzId });
  }

  /** Owner only. Writes the whole list in order; a slot named by its id keeps its taker, one left out is removed. */
  async saveSlots(einsatzId: string, slots: readonly SlotDraft[]): Promise<EinsatzCrew | null> {
    return this.act<EinsatzCrew | null>('save_einsatz_slots', { p_einsatz: einsatzId, p_slots: slots }, null);
  }

  /**
   * Answers and takes a slot. `slotId` null means "no slot": pass the current
   * one to keep it. Updates `sharedEinsaetze` so an open HQ card follows.
   */
  async respond(einsatzId: string, answer: RsvpAnswer, slotId: string | null = null): Promise<EinsatzCrew | null> {
    const crew = await this.act<EinsatzCrew | null>('respond_einsatz', { p_einsatz: einsatzId, p_answer: answer, p_slot: slotId }, null);
    if (crew) {
      this.sharedEinsaetze.update((rows) => rows.map((r) => (r.einsatz_id === einsatzId ? { ...r, crew } : r)));
    }
    return crew;
  }

  // --- Envelope ------------------------------------------------------------

  /** Typed locally: these RPCs are not in the generated client types. */
  private async call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = args
      ? await this.sb.client.rpc(fn as never, args as never)
      : await this.sb.client.rpc(fn as never);
    if (error) throw error;
    return data as unknown as T;
  }

  private keyOf(fn: string, e: unknown): string {
    return socialErrorKey(messageOf(e)) ?? toErrorKey('social', fn, e);
  }

  /** Loads one list: failure goes to its entry in `loadErrors` and leaves the last good value in place. */
  private async load<T>(what: SocialLoad, fn: string): Promise<T | null> {
    const res = await this.read<T>(fn);
    if (!res) return null;
    this.loadErrors.update((errors) => {
      const next = { ...errors };
      if (res.kind === 'error') next[what] = res.key;
      else delete next[what];
      return next;
    });
    return res.kind === 'ok' ? res.data : null;
  }

  /** A read that leaves `busy` and `error` alone, those belong to actions. */
  private async read<T>(fn: string, args?: Record<string, unknown>): Promise<LoadResult<T>> {
    const account = this.account.now();
    let res: LoadResult<T>;
    try {
      res = { kind: 'ok', data: await this.call<T>(fn, args) };
    } catch (e) {
      res = { kind: 'error', key: this.keyOf(fn, e) };
    }
    return this.account.still(account) ? res : null;
  }

  /** An action: `busy` while it runs, failure goes to `error` and resolves to `fallback`. */
  private act<T>(fn: string, args: Record<string, unknown> | undefined, fallback: T): Promise<T> {
    return this.envelope(fn, () => this.call<T>(fn, args), fallback);
  }

  /** An action whose RPC returns nothing. */
  private done(fn: string, args?: Record<string, unknown>): Promise<boolean> {
    return this.envelope(fn, () => this.call<unknown>(fn, args).then(() => true), false);
  }

  private async envelope<T>(fn: string, run: () => Promise<T>, fallback: T): Promise<T> {
    const account = this.account.now();
    this.busy.set(true);
    this.error.set(null);
    try {
      const data = await run();
      return this.account.still(account) ? data : fallback;
    } catch (e) {
      if (this.account.still(account)) this.error.set(this.keyOf(fn, e));
      return fallback;
    } finally {
      if (this.account.still(account)) this.busy.set(false);
    }
  }
}

function audienceArgs(to: Exclude<ShareAudience, { teamId: string }>): { p_friend: string | null; p_group: string | null } {
  return 'friendId' in to ? { p_friend: to.friendId, p_group: null } : { p_friend: null, p_group: to.groupId };
}

/** The call that saves one switch; null when the four old facets are not known yet. */
function visibilityRequest(saved: MySocialVisibility | null, c: VisibilityChange): { fn: string; args: Record<string, unknown> } | null {
  const friend = 'friendId' in c ? c.friendId : null;
  if (c.facet === 'play') {
    return friend === null
      ? { fn: 'set_my_play_visibility', args: { p_on: c.on } }
      : { fn: 'set_friend_play_visibility', args: { p_friend: friend, p_on: c.on } };
  }
  if (!saved) return null;
  const next = applyVisibilityChange(saved, c);
  const v = friend === null ? next.general : overrideFor(next, friend);
  const facets = { p_hangar: v.hangar, p_flagship: v.flagship, p_presence: v.presence, p_stats: v.stats };
  return friend === null
    ? { fn: 'set_my_social_visibility', args: facets }
    : { fn: 'set_friend_visibility', args: { p_friend: friend, ...facets } };
}

function messageOf(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return '';
}
