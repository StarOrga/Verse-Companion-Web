import { DuelMetric, DuelMetricKey, FriendDuelScored } from './social-duel.types';

/** One metric row; scored for me unless said otherwise. */
export const duelMetric = (key: DuelMetricKey, over: Partial<DuelMetric> = {}): DuelMetric => ({
  key,
  better: key === 'downed_rate' || key === 'ships_lost_rate' ? 'fewer' : 'more',
  me: 1,
  friend: 0,
  friend_hidden: false,
  status: 'scored',
  me_points: 2,
  friend_points: 0,
  ...over,
});

const row = (key: DuelMetricKey, me: number, friend: number, me_points: number, friend_points: number) =>
  duelMetric(key, { me, friend, me_points, friend_points });

/** The worked example of #1414: 11 : 9 with every value scored and shown. */
export const workedDuel = (over: Partial<FriendDuelScored> = {}): FriendDuelScored => ({
  status: 'ok',
  window_days: 30,
  me_shares_play: true,
  friend_shares_play: true,
  me_live: true,
  me_recent: false,
  scored: 10,
  me: 11,
  friend: 9,
  categories: [
    { key: 'contracts', me: 2, friend: 2, scored: 2, metrics: [row('contracts_completed', 42, 31, 2, 0), row('success_rate', 88, 94, 0, 2)] },
    { key: 'trade', me: 1, friend: 3, scored: 2, metrics: [row('sales', 1_240_000, 1_215_000, 1, 1), row('refinery', 6, 9, 0, 2)] },
    { key: 'survival', me: 3, friend: 1, scored: 2, metrics: [row('downed_rate', 0.5, 0.8, 2, 0), row('ships_lost_rate', 0.3, 0.3, 1, 1)] },
    { key: 'exploration', me: 3, friend: 1, scored: 2, metrics: [row('destinations', 17, 12, 2, 0), row('kartograph_rank', 3, 3, 1, 1)] },
    { key: 'crew', me: 2, friend: 2, scored: 2, metrics: [row('einsaetze_done', 4, 2, 2, 0), row('blueprints', 0, 5, 0, 2)] },
  ],
  ...over,
});

const ALWAYS_SHOWN: readonly DuelMetricKey[] = ['contracts_completed', 'kartograph_rank', 'einsaetze_done'];

/** The same duel when the play values are not shared both ways: the points stay, the friend's numbers are gone. */
export const hiddenDuel = (over: Partial<FriendDuelScored> = {}): FriendDuelScored => {
  const full = workedDuel();
  return {
    ...full,
    friend_shares_play: false,
    categories: full.categories.map((c) => ({
      ...c,
      metrics: c.metrics.map((m) => (ALWAYS_SHOWN.includes(m.key) ? m : { ...m, friend: null, friend_hidden: true })),
    })),
    ...over,
  };
};
