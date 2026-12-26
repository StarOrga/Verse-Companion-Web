import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { AnalyticsService } from '../core/analytics.service';
import { toErrorKey } from '../core/describe-error';
import { SupabaseClientProvider } from '../core/supabase.client';
import { accountScope } from './account-scope';
import { LoadResult, Team, TeamEinsatzShare, TeamMember, TeamRole, socialErrorKey } from './social.types';

/**
 * Real groups (#903): create, join with a code, rotate, leave, remove a member,
 * change a role, delete, and the member list. Every call is an RPC; the tables
 * accept no client write. Sharing an Einsatz with a group goes through
 * `SocialService.shareEinsatz(id, { teamId })`, the one invite path.
 *
 * `error` / `loadError` / `memberErrors` hold an i18n key, never a message. A change of the signed-in
 * user empties the store and drops answers that still arrive for the previous one.
 */
@Injectable({ providedIn: 'root' })
export class TeamsService {
  private readonly injector = inject(Injector);
  private readonly analytics = inject(AnalyticsService);
  private get sb(): SupabaseClientProvider {
    return this.injector.get(SupabaseClientProvider);
  }

  private readonly account = accountScope(() => this.reset());

  readonly teams = signal<Team[]>([]);
  readonly members = signal<ReadonlyMap<string, TeamMember[]>>(new Map());
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** The group list's own failure; a member list keeps its own in {@link memberErrors}, by group id. */
  readonly loadError = signal<string | null>(null);
  readonly memberErrors = signal<ReadonlyMap<string, string>>(new Map());
  readonly loaded = signal(false);
  readonly count = computed(() => this.teams().length);

  private reset(): void {
    this.teams.set([]);
    this.members.set(new Map());
    this.memberErrors.set(new Map());
    this.busy.set(false);
    this.error.set(null);
    this.loadError.set(null);
    this.invalidCode.set(false);
    this.loaded.set(false);
  }

  async load(): Promise<void> {
    const account = this.account.now();
    try {
      const rows = await this.call<Team[]>('list_my_groups');
      if (!this.account.still(account)) return;
      this.teams.set(rows ?? []);
      this.loadError.set(null);
    } catch (e) {
      if (!this.account.still(account)) return;
      this.loadError.set(this.keyOf('list_my_groups', e));
    }
    this.loaded.set(true);
  }

  async loadMembers(groupId: string): Promise<void> {
    const account = this.account.now();
    try {
      const rows = await this.call<TeamMember[]>('list_group_members', { p_group: groupId });
      if (!this.account.still(account)) return;
      this.members.update((m) => new Map(m).set(groupId, rows ?? []));
      this.memberErrors.update((m) => new Map([...m].filter(([id]) => id !== groupId)));
    } catch (e) {
      if (!this.account.still(account)) return;
      this.memberErrors.update((m) => new Map(m).set(groupId, this.keyOf('list_group_members', e)));
    }
  }

  async create(name: string): Promise<string | null> {
    const res = await this.act<{ id: string } | null>('create_group', { p_name: name.trim() }, null);
    if (res) await this.load();
    return res?.id ?? null;
  }

  /** Resolves true when joined. A wrong, expired or rotated code sets `invalidCode`. */
  readonly invalidCode = signal(false);
  async join(code: string): Promise<boolean> {
    this.invalidCode.set(false);
    const id = await this.act<string | null>('join_group', { p_code: code }, null);
    if (id === null) {
      if (!this.error()) this.invalidCode.set(true);
      return false;
    }
    await this.load();
    return true;
  }

  async rotate(groupId: string): Promise<boolean> {
    const res = await this.act<{ invite_code: string } | null>('rotate_group_invite', { p_group: groupId }, null);
    if (res) await this.load();
    return res !== null;
  }

  async leave(groupId: string): Promise<boolean> {
    return this.mutate('leave_group', { p_group: groupId });
  }

  async remove(groupId: string, userId: string): Promise<boolean> {
    const ok = await this.mutate('remove_group_member', { p_group: groupId, p_member: userId }, false);
    if (ok || this.gone()) await Promise.all([this.loadMembers(groupId), this.load()]);
    return ok;
  }

  async setRole(groupId: string, userId: string, role: TeamRole): Promise<boolean> {
    const ok = await this.mutate('set_group_member_role', { p_group: groupId, p_member: userId, p_role: role }, false);
    if (ok) await this.loadMembers(groupId);
    else if (this.gone()) await Promise.all([this.loadMembers(groupId), this.load()]);
    return ok;
  }

  async delete(groupId: string): Promise<boolean> {
    return this.mutate('delete_group', { p_group: groupId });
  }

  private async mutate(fn: string, args: Record<string, unknown>, reload = true): Promise<boolean> {
    const ok = await this.envelope(fn, () => this.call<unknown>(fn, args).then(() => true), false);
    if (reload && (ok || this.gone())) await this.load();
    return ok;
  }

  /** The group was deleted, or the reader or the member left it: the lists on screen are out of date. */
  private gone(): boolean {
    return this.error() === 'social.error.groupNotFound';
  }

  private act<T>(fn: string, args: Record<string, unknown>, fallback: T): Promise<T> {
    return this.envelope(fn, () => this.call<T>(fn, args), fallback);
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

  private async call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = args
      ? await this.sb.client.rpc(fn as never, args as never)
      : await this.sb.client.rpc(fn as never);
    if (error) throw error;
    return data as unknown as T;
  }

  /** The groups one of the caller's Einsatz is shared with. A failure is no "shared with nobody". */
  async einsatzShares(einsatzId: string): Promise<LoadResult<TeamEinsatzShare[]>> {
    const account = this.account.now();
    let res: LoadResult<TeamEinsatzShare[]>;
    try {
      res = { kind: 'ok', data: (await this.call<TeamEinsatzShare[]>('list_einsatz_group_shares', { p_einsatz: einsatzId })) ?? [] };
    } catch (e) {
      res = { kind: 'error', key: this.keyOf('list_einsatz_group_shares', e) };
    }
    return this.account.still(account) ? res : null;
  }

  async unshareEinsatz(einsatzId: string, groupId: string): Promise<boolean> {
    const ok = await this.mutate('unshare_einsatz_from_group', { p_einsatz: einsatzId, p_group: groupId }, false);
    if (ok) this.analytics.track('social:share_revoke', { kind: 'einsatz' });
    return ok;
  }

  private keyOf(fn: string, e: unknown): string {
    const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : '';
    return socialErrorKey(msg) ?? toErrorKey('social', fn, e);
  }
}
