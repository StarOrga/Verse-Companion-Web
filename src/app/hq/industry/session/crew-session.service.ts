import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../auth/auth.service';
import { accountScope } from '../../../core/account-scope';
import { AnalyticsService } from '../../../core/analytics.service';
import { toErrorKey } from '../../../core/describe-error';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { CrewRole, ShareMode } from '../../mining/data/work-order.types';
import { newClientId } from '../../data/hq-supplies-sync';
import { LoadState } from '../data/industry-gear.service';
import { BoardJob } from '../data/board';
import { CREW_SESSION_ERRORS, CrewSession, CrewSessionError, CrewSessionKind, CrewSessionState, EntryContent, mergeCrewState } from './crew-session.types';

type Answer = { ok: true; [k: string]: unknown } | { ok: false; error?: string };
/** How often a session on screen asks for what changed (contract rule 10). */
export const CREW_POLL_MS = 5_000;

/** An open session of an operation, as the people it is shared with see it. */
export interface EinsatzSession extends CrewSession {
  readonly members: number;
  readonly joined: boolean;
}

/** i18n key of a refusal. */
export const crewErrorKey = (error: string | undefined): string =>
  (CREW_SESSION_ERRORS as readonly string[]).includes(error ?? '') ? `errors.crewSession.${error as CrewSessionError}` : 'errors.generic';

/**
 * Shared sessions with a join code. Everything goes through the functions `crew_session_*`; no table is readable.
 * After each change the state is read again, so the page always shows what is stored; only changed entries travel.
 */
@Injectable({ providedIn: 'root' })
export class CrewSessionService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);
  private readonly scope = accountScope(() => this.clear());

  /** Open sessions the reader is in, the newest change first. */
  readonly mine = signal<readonly CrewSession[]>([]);
  readonly mineState = signal<LoadState>('idle');
  readonly mineError = signal<string | null>(null);

  /** The states read so far, by session id. */
  private readonly states = signal<ReadonlyMap<string, CrewSessionState>>(new Map());
  /** i18n key of the last refused or failed change, else null. */
  readonly actionError = signal<string | null>(null);

  /** The refinery jobs of every session read so far, for the refinery board. */
  readonly jobs = computed<readonly BoardJob[]>(() =>
    [...this.states().values()].flatMap(({ session, members, entries }) =>
      entries.flatMap((e) => (e.type === 'job'
        ? [{ id: e.id, sessionId: session.id, by: `${session.name} · ${members.find((m) => m.userId === e.authorId)?.name || '–'}`, done: e.doneAt !== null, ...e.data }]
        : [])),
    ),
  );

  readonly me = computed(() => this.auth.user()?.id ?? null);

  stateOf(id: string): CrewSessionState | null {
    return this.states().get(id) ?? null;
  }

  async loadMine(): Promise<void> {
    if (!this.me()) return;
    const same = this.scope.capture();
    if (this.mineState() !== 'ready') this.mineState.set('loading');
    this.mineError.set(null);
    try {
      const a = await this.call('crew_session_mine', {});
      if (!same()) return;
      if (!a.ok) this.mineError.set(crewErrorKey(a.error));
      else this.mine.set((a['sessions'] as CrewSession[] | undefined) ?? []);
      this.mineState.set(a.ok ? 'ready' : 'error');
    } catch (err) {
      if (!same()) return;
      this.mineError.set(toErrorKey('hq', 'loadCrewSessions', err));
      this.mineState.set('error');
    }
  }

  /** Reads what changed in one session. Null = fine, else an i18n key (the state read before stays). */
  async refresh(id: string): Promise<string | null> {
    const same = this.scope.capture();
    const before = this.stateOf(id);
    try {
      const a = await this.call('crew_session_state', { p_id: id, p_since: before?.session.revision ?? 0 });
      if (!same()) return null;
      if (!a.ok) {
        // The reader is out of it: what was read before is not his any more.
        this.states.update((m) => new Map([...m].filter(([k]) => k !== id)));
        return crewErrorKey(a.error);
      }
      // Two answers can overtake each other: an older one is merged into the newer state without taking it back.
      const now = this.stateOf(id);
      const next = mergeCrewState(now, a as unknown as CrewSessionState);
      if (!now || next.session.revision >= now.session.revision) this.states.update((m) => new Map(m).set(id, next));
      return null;
    } catch (err) {
      return toErrorKey('hq', 'loadCrewSession', err);
    }
  }

  async create(name: string, kind: CrewSessionKind, einsatzId: string | null): Promise<CrewSession | null> {
    const s = (await this.change('crew_session_create', { p_name: name, p_kind: kind, p_einsatz: einsatzId }))?.['session'] as CrewSession | undefined;
    if (!s) return null;
    this.analytics.track('hq:crew_session_create', { kind, linked: einsatzId !== null });
    await this.loadMine();
    return s;
  }
  async join(code: string, role: CrewRole | null = null): Promise<CrewSession | null> {
    const s = (await this.change('crew_session_join', { p_code: code, p_role: role }))?.['session'] as CrewSession | undefined;
    if (!s) return null;
    this.analytics.track('hq:crew_session_accept', { kind: s.kind, linked: s.einsatzId !== null });
    await this.loadMine();
    return s;
  }

  /** Adds an entry, or changes the one with this id. */
  async put(id: string, content: EntryContent, entryId: string = newClientId()): Promise<boolean> {
    const ok = await this.changeIn(id, 'crew_session_put', { p_entry: { id: entryId, type: content.type, data: content.data } });
    if (ok) this.analytics.track('hq:crew_session_update', { type: content.type });
    return ok;
  }
  removeEntry(id: string, entryId: string, type: EntryContent['type']): Promise<boolean> {
    return this.changeIn(id, 'crew_session_put', { p_entry: { id: entryId, type, data: {}, deleted: true } });
  }
  done(id: string, entryId: string, done: boolean): Promise<boolean> {
    return this.changeIn(id, 'crew_session_done', { p_entry_id: entryId, p_done: done });
  }
  role(id: string, role: CrewRole): Promise<boolean> {
    return this.changeIn(id, 'crew_session_role', { p_role: role });
  }
  shares(id: string, mode: ShareMode, units: Readonly<Record<string, number>> | null): Promise<boolean> {
    return this.changeIn(id, 'crew_session_shares', { p_mode: mode, p_shares: units });
  }
  newCode(id: string): Promise<boolean> {
    return this.changeIn(id, 'crew_session_new_code', {});
  }
  removeMember(id: string, userId: string): Promise<boolean> {
    return this.changeIn(id, 'crew_session_remove', { p_user: userId });
  }
  async leave(id: string): Promise<boolean> {
    if (!(await this.change('crew_session_leave', { p_id: id }))) return false;
    this.states.update((m) => new Map([...m].filter(([k]) => k !== id)));
    await this.loadMine();
    return true;
  }
  async close(id: string): Promise<boolean> {
    const ok = await this.changeIn(id, 'crew_session_close', {});
    if (!ok) return false;
    const s = this.stateOf(id);
    this.analytics.track('hq:crew_session_close', { kind: s?.session.kind ?? 'mining', members: s?.members.filter((m) => !m.leftAt).length ?? 0, entries: s?.entries.length ?? 0 });
    await this.loadMine();
    return true;
  }

  /** The open sessions of an operation the reader owns or that is shared with him; empty when there is none to see. */
  async ofEinsatz(einsatzId: string): Promise<readonly EinsatzSession[]> {
    const a = await this.call('crew_sessions_of_einsatz', { p_einsatz: einsatzId });
    return a.ok ? ((a['sessions'] as EinsatzSession[] | undefined) ?? []) : [];
  }

  private async changeIn(id: string, fn: string, args: Record<string, unknown>): Promise<boolean> {
    if (!(await this.change(fn, { p_id: id, ...args }))) return false;
    await this.refresh(id);
    return true;
  }

  /** One change; null with `actionError` set when it was refused or failed. */
  private async change(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const same = this.scope.capture();
    this.actionError.set(null);
    try {
      const a = await this.call(fn, args);
      if (!same()) return null;
      if (a.ok) return a;
      this.actionError.set(crewErrorKey(a.error));
    } catch (err) {
      if (same()) this.actionError.set(toErrorKey('hq', fn, err));
    }
    return null;
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<Answer> {
    const { data, error } = await this.sb.client.rpc(fn as never, args as never);
    if (error) throw error;
    return (data ?? { ok: false }) as unknown as Answer;
  }

  private clear(): void {
    this.mine.set([]);
    this.mineState.set('idle');
    this.mineError.set(null);
    this.states.set(new Map());
    this.actionError.set(null);
  }
}
