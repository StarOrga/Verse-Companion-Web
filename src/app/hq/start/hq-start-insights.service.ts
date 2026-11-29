import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { toErrorKey } from '../../core/describe-error';
import type { HqLiveEventRow, HqStats } from '../data/hq-db.types';
import { HqStatsService } from '../data/hq-stats.service';
import { HqAppConnectionService } from '../now/hq-app-connection.service';
import { HqLiveStore } from '../now/hq-live.store';
import { LOGBOOK_EVENT_TYPES, groupSessions } from '../stats/hq-sessions.util';
import { HqInsight, hqInsights } from './hq-insights';

const DAY_MS = 86_400_000;
/** The banner's period: the same 30 days the Statistik page opens on and the logbook covers. */
export const INSIGHT_DAYS = 30;
const EVENT_LIMIT = 2000;

type Ev = Pick<HqLiveEventRow, 'type' | 'at' | 'data'>;

/**
 * What the statistics banner of HQ Start reads: the `hq_stats` RPC for 30 days and the logbook's events of the same
 * period (sessions, shops), turned into ranked insights by {@link hqInsights}. Two reads, loaded once per visit of
 * Start; a failed read is an error with retry, never the empty state.
 */
@Injectable({ providedIn: 'root' })
export class HqStartInsightsService {
  private readonly auth = inject(AuthService);
  private readonly statsSvc = inject(HqStatsService);
  private readonly store = inject(HqLiveStore);
  private readonly conn = inject(HqAppConnectionService);

  private readonly stats = signal<HqStats | null>(null);
  private readonly events = signal<readonly Ev[]>([]);
  private readonly loadedAt = signal<number | null>(null);
  readonly loading = signal(false);
  /** i18n key of the last failed load, never raw text. */
  readonly error = signal<string | null>(null);
  readonly loaded = computed(() => this.loadedAt() !== null);

  /** Every insight the data supports, most relevant first; empty = no statistics yet. */
  readonly insights = computed<HqInsight[]>(() => {
    const at = this.loadedAt();
    if (at === null) return [];
    const events = this.events();
    return hqInsights({
      stats: this.stats(),
      sessions: groupSessions(events, this.conn.gameLive()),
      trades: events.filter((e) => e.type === 'shop.purchase').map((e) => ({ shop: typeof e.data?.['shop'] === 'string' ? (e.data['shop'] as string) : '' })),
      now: at,
    });
  });

  private seq = 0;

  async load(): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) return;
    const mine = ++this.seq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const now = Date.now();
      const since = new Date(now - INSIGHT_DAYS * DAY_MS).toISOString();
      const [stats, events] = await Promise.all([
        this.statsSvc.fetch('30d'),
        this.store.fetchEventsOfTypes(uid, LOGBOOK_EVENT_TYPES, since, EVENT_LIMIT),
      ]);
      if (mine !== this.seq) return;
      this.stats.set(stats);
      this.events.set(events);
      this.loadedAt.set(now);
    } catch (err) {
      if (mine !== this.seq) return;
      this.error.set(toErrorKey('hq', 'stats.load', err, { range: '30d' }));
    } finally {
      if (mine === this.seq) this.loading.set(false);
    }
  }
}
