/**
 * Types + pure helpers for the duel with a friend (#1414, RPC `friend_duel`).
 * The server scores; nothing here recalculates a point. A value the friend
 * hides is absent from the answer, and nothing drawn from it (bar, difference,
 * reason) may appear either.
 */

export type DuelCategoryKey = 'contracts' | 'trade' | 'survival' | 'exploration' | 'crew';

export type DuelMetricKey =
  | 'contracts_completed'
  | 'success_rate'
  | 'sales'
  | 'refinery'
  | 'downed_rate'
  | 'ships_lost_rate'
  | 'destinations'
  | 'kartograph_rank'
  | 'einsaetze_done'
  | 'blueprints';

export type DuelMetricStatus = 'scored' | 'not_comparable' | 'no_data' | 'below_minimum';

export interface DuelMetric {
  key: DuelMetricKey;
  better: 'more' | 'fewer';
  me: number | null;
  friend: number | null;
  friend_hidden: boolean;
  status: DuelMetricStatus;
  me_points: number;
  friend_points: number;
}

export interface DuelCategory {
  key: DuelCategoryKey;
  me: number;
  friend: number;
  scored: number;
  metrics: DuelMetric[];
}

export interface FriendDuelScored {
  status: 'ok';
  window_days: number;
  me_shares_play: boolean;
  friend_shares_play: boolean;
  /** I have Game.log events in the window. */
  me_live: boolean;
  /** My sync started inside the window. */
  me_recent: boolean;
  scored: number;
  /** Null when fewer than {@link DUEL_MIN_SCORED} metrics could be scored. */
  me: number | null;
  friend: number | null;
  categories: DuelCategory[];
}

/** One of the two hides the comparison numbers (`stats`): nothing is calculated. */
export interface FriendDuelOff {
  status: 'off';
  off_by_me: boolean;
}

export type FriendDuel = FriendDuelScored | FriendDuelOff;

/** Like `FriendOverviewResult`: `missing` is a real answer, `error` needs a retry. */
export type FriendDuelResult = { kind: 'ok'; data: FriendDuel } | { kind: 'missing' } | { kind: 'error'; key: string };

export const DUEL_MIN_SCORED = 3;

export type DuelLead = 'me' | 'friend' | 'level';

export function leadOf(me: number, friend: number): DuelLead {
  return me === friend ? 'level' : me > friend ? 'me' : 'friend';
}

/** The headline, or null when there is too little to call a result. */
export function duelHeadline(d: FriendDuelScored): { me: number; friend: number; lead: DuelLead } | null {
  if (d.me === null || d.friend === null || d.scored < DUEL_MIN_SCORED) return null;
  return { me: d.me, friend: d.friend, lead: leadOf(d.me, d.friend) };
}

export function metricTotal(d: FriendDuelScored): number {
  return d.categories.reduce((n, c) => n + c.metrics.length, 0);
}

export function hasHiddenValues(d: FriendDuelScored): boolean {
  return d.categories.some((c) => c.metrics.some((m) => m.friend_hidden));
}

/** Why a row has no points. For a hidden value the reason itself would tell something, so it stays general. */
export function unscoredReason(m: DuelMetric): Exclude<DuelMetricStatus, 'scored'> | null {
  if (m.status === 'scored') return null;
  return m.friend_hidden ? 'not_comparable' : m.status;
}

/** Both bar lengths in % of the larger value; null when one value is unknown or hidden. */
export function duelBars(m: DuelMetric): { me: number; friend: number } | null {
  if (m.status !== 'scored' || m.friend_hidden || m.me === null || m.friend === null) return null;
  const max = Math.max(m.me, m.friend);
  // A value above zero never vanishes.
  const share = (v: number) => (max <= 0 || v <= 0 ? 0 : Math.max(6, Math.round((v / max) * 100)));
  return { me: share(m.me), friend: share(m.friend) };
}

/** How a metric is written: percent, a rate with one decimal, or a whole number. */
export function duelNumberFormat(key: DuelMetricKey): Intl.NumberFormatOptions {
  if (key === 'success_rate') return { style: 'percent', maximumFractionDigits: 0 };
  if (key === 'downed_rate' || key === 'ships_lost_rate') return { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  return { maximumFractionDigits: 0 };
}

export function formatDuelValue(key: DuelMetricKey, value: number, locale: string): string {
  return new Intl.NumberFormat(locale, duelNumberFormat(key)).format(key === 'success_rate' ? value / 100 : value);
}
