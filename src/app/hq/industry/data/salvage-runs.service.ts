import { Injectable, inject, signal } from '@angular/core';
import { AuthService } from '../../../auth/auth.service';
import { accountScope } from '../../../core/account-scope';
import { AnalyticsService } from '../../../core/analytics.service';
import { toErrorKey } from '../../../core/describe-error';
import { logWarn } from '../../../core/log';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { newClientId } from '../../data/hq-supplies-sync';
import { LoadState } from './industry-gear.service';
import { RunWreck, SalvageRun } from './salvage';

/** Limits the database enforces (20270102090100_hq_salvage_runs.sql). */
export const RUNS_MAX = 300;
export const RUN_WRECKS_MAX = 60;
export const RUN_LIMIT_KEY = 'errors.salvageRun.limit';

interface RunRow {
  id: string;
  started_at: string;
  ended_at: string | null;
  ship_class: string | null;
  wrecks: unknown;
  auec: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** Stored list -> wrecks; anything malformed is left out. */
export function readWrecks(raw: unknown): RunWreck[] {
  return (Array.isArray(raw) ? (raw as Partial<Record<keyof RunWreck, unknown>>[]) : []).flatMap((w) =>
    w && typeof w.id === 'string'
      ? [{
          id: w.id,
          shipClass: typeof w.shipClass === 'string' ? w.shipClass : null,
          label: typeof w.label === 'string' ? w.label : '',
          rmcScu: num(w.rmcScu),
          cmScu: num(w.cmScu),
          partsAuec: num(w.partsAuec),
        }]
      : [],
  );
}

/** The reader's own salvage runs (`hq_salvage_runs`, owner-only RLS): read once, every change written as a whole row. */
@Injectable({ providedIn: 'root' })
export class SalvageRunsService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);
  private readonly scope = accountScope(() => {
    this.runs.set([]);
    this.state.set('idle');
    this.error.set(null);
    this.saveError.set(null);
  });

  /** Newest first. */
  readonly runs = signal<readonly SalvageRun[]>([]);
  readonly state = signal<LoadState>('idle');
  /** i18n keys of a failed read and of a failed write, else null. */
  readonly error = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);

  async load(): Promise<void> {
    if (!this.auth.user()?.id || this.state() === 'loading') return;
    const same = this.scope.capture();
    if (this.state() !== 'ready') this.state.set('loading');
    this.error.set(null);
    try {
      const { data, error } = await this.table().select('id, started_at, ended_at, ship_class, wrecks, auec').order('started_at', { ascending: false }).limit(RUNS_MAX);
      if (error) throw error;
      if (!same()) return;
      this.runs.set(((data ?? []) as unknown as RunRow[]).map((r) => ({ id: r.id, startedAt: r.started_at, endedAt: r.ended_at, shipClass: r.ship_class, wrecks: readWrecks(r.wrecks), auec: r.auec })));
      this.state.set('ready');
    } catch (err) {
      if (!same()) return;
      this.error.set(toErrorKey('hq', 'loadSalvageRuns', err));
      this.state.set('error');
    }
  }

  start(shipClass: string | null): Promise<boolean> {
    return this.save({ id: newClientId(), startedAt: new Date().toISOString(), endedAt: null, shipClass, wrecks: [], auec: null });
  }

  /** Writes a run. On a failure the list keeps what is stored, and `saveError` says why. */
  async save(run: SalvageRun): Promise<boolean> {
    const same = this.scope.capture();
    this.saveError.set(null);
    const isNew = !this.runs().some((r) => r.id === run.id);
    const { error } = await this.table().upsert({
      id: run.id, started_at: run.startedAt, ended_at: run.endedAt, ship_class: run.shipClass, wrecks: run.wrecks, auec: run.auec, updated_at: new Date().toISOString(),
    } as never);
    if (!same()) return false;
    if (error) {
      logWarn('hq', 'salvage run could not be saved', error);
      const full = /row limit reached/.test(error.message);
      this.saveError.set(full ? RUN_LIMIT_KEY : toErrorKey('hq', 'saveSalvageRun', error));
      return false;
    }
    this.runs.update((rs) => [...rs.filter((r) => r.id !== run.id), run].sort((a, b) => b.startedAt.localeCompare(a.startedAt)));
    this.analytics.track('hq:salvage_run_update', { new: isNew, ended: run.endedAt !== null, wrecks: run.wrecks.length, sold: run.auec !== null });
    return true;
  }

  async remove(id: string): Promise<boolean> {
    const same = this.scope.capture();
    this.saveError.set(null);
    const { error } = await this.table().delete().eq('id', id);
    if (!same()) return false;
    if (error) {
      this.saveError.set(toErrorKey('hq', 'removeSalvageRun', error));
      return false;
    }
    this.runs.update((rs) => rs.filter((r) => r.id !== id));
    return true;
  }

  private table() {
    return this.sb.client.from('hq_salvage_runs' as never);
  }
}
