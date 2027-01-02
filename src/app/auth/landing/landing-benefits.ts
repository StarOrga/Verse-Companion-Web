/**
 * The 30 benefits of the signed-out start page. Every visit shows three, one from each lane, so the
 * three always speak to three different readers about three different topics, and one of them is always
 * about the patch, the news or the game's data (owner, 2027-01-02).
 *
 * A benefit is a promise: the comment beside it names the file that keeps it. Remove the line together
 * with the feature. The texts are `auth.landing.perks.<id>` and `auth.landing.for.<audience>`.
 */
export type BenefitLane = 'pulse' | 'ships' | 'life';

export type BenefitAudience =
  | 'tester' | 'newshound' | 'nerd'
  | 'shipLover' | 'tinkerer' | 'fighter'
  | 'trader' | 'miner' | 'crew' | 'aesthete' | 'planner';

export type BenefitTopic =
  | 'patch' | 'news' | 'gameData'
  | 'fleet' | 'fitting' | 'combat'
  | 'trade' | 'mining' | 'friends' | 'pictures' | 'whereTo';

export interface Benefit {
  readonly id: string;
  readonly lane: BenefitLane;
  readonly audience: BenefitAudience;
  readonly topic: BenefitTopic;
}

const of = (lane: BenefitLane, audience: BenefitAudience, topic: BenefitTopic) =>
  (id: string): Benefit => ({ id, lane, audience, topic });

const patch = of('pulse', 'tester', 'patch');
const news = of('pulse', 'newshound', 'news');
const gameData = of('pulse', 'nerd', 'gameData');
const fleet = of('ships', 'shipLover', 'fleet');
const fitting = of('ships', 'tinkerer', 'fitting');
const combat = of('ships', 'fighter', 'combat');
const trade = of('life', 'trader', 'trade');
const mining = of('life', 'miner', 'mining');
const friends = of('life', 'crew', 'friends');
const pictures = of('life', 'aesthete', 'pictures');
const whereTo = of('life', 'planner', 'whereTo');

/** Order of the lanes on the page before the visit's own rotation. */
export const BENEFIT_LANES: readonly BenefitLane[] = ['pulse', 'ships', 'life'];

export const BENEFITS: readonly Benefit[] = [
  patch('stability'), //     news/patch-stability.ts, news/stability-chip.component.ts
  patch('patchDelta'), //    codex/holo/codex-holo-patch-delta.component.ts, codex/codex-build-diff.ts
  patch('nextPatch'), //     news/patch-stats.ts (computePatchForecast), news/patch-cadence.component.ts
  news('devTalk'), //        news/channel-icons.ts (Comm-Link, Spectrum, YouTube), news/news-list.component.ts
  news('events'), //         news/news-events.ts, news/events-teaser.component.ts (news.events.countdownAria)
  news('upcoming'), //       codex/upcoming-ships.service.ts
  gameData('gameFiles'), //  codex/codex.service.ts, filled from the game files by the Data Uploader
  gameData('shops'), //      codex/uex-shop.service.ts, codex/shops/shop.component.ts
  gameData('keybinds'), //   codex/keybinds.component.ts
  gameData('languages'), //  core/locale/locale.types.ts (APP_LANGUAGES, 15), codex/description-translations.ts

  fleet('holo3d'), //        codex/asset-package/asset-package-viewer.component.ts (turn, zoom, part groups)
  fleet('decks'), //         codex/holo/ship-interior-3d.component.ts
  fleet('hangarImport'), //  browser-extension/, hangar/hangar-import-page.component.ts
  fitting('loadout'), //     codex/codex-loadout-draft.ts, codex/codex-swap-picker.component.ts
  fitting('energy'), //      codex/holo/codex-holo-energy.component.ts, codex/codex-power.ts
  fitting('crafting'), //    codex/blueprint-detail.component.ts, codex/codex-crafting.ts
  fitting('shareLoadout'), // social/loadout-share.service.ts, hangar/shared-loadout-adopter.service.ts
  combat('rank'), //         codex/codex-rank.ts, codex/holo/holo-rank.component.ts
  combat('compare'), //      codex/codex-compare-tray.component.ts
  combat('fpsSet'), //       codex/set/codex-set.component.ts, codex/fps-list.component.ts

  trade('tradeRoutes'), //   codex/trade-routes/trade-routes.component.ts
  trade('cargo'), //         codex/holo/ (cargo view of the Holotable)
  mining('crack'), //        codex/refinery/, hq/mining/ (mining and salvage helper)
  mining('refinery'), //     codex/refinery/refinery-reference.component.ts
  friends('payout'), //      hq/mining/mining-payout-table.component.ts
  friends('session'), //     hq/social/ (shared session with a join code)
  friends('duel'), //        social/social-duel.component.ts
  pictures('wallpapers'), // starscape/starscape.component.ts
  whereTo('stock'), //       hq/chart/hq-chart-stage.component.ts, hq/stock/
  whereTo('wishes'), //      hq/plan/hq-need-sources.service.ts
];

export interface BenefitPick {
  readonly shown: readonly Benefit[];
  /** What to hand in at the next visit: the ids shown in this round, oldest first. */
  readonly seen: readonly string[];
}

/**
 * Three benefits for this visit. Each lane works through its ten before it starts over, and starting
 * over never repeats what the visit before showed.
 */
export function pickBenefits(seen: readonly string[], random: () => number = Math.random): BenefitPick {
  let kept = seen.filter((id) => BENEFITS.some((b) => b.id === id));
  const picked = BENEFIT_LANES.map((lane) => {
    const mine = BENEFITS.filter((b) => b.lane === lane);
    let open = mine.filter((b) => !kept.includes(b.id));
    if (open.length === 0) {
      const last = kept.filter((id) => mine.some((b) => b.id === id)).at(-1);
      kept = kept.filter((id) => !mine.some((b) => b.id === id));
      open = mine.filter((b) => b.id !== last);
    }
    return open[Math.floor(random() * open.length)];
  });
  const first = Math.floor(random() * picked.length);
  return {
    shown: picked.map((_, i) => picked[(first + i) % picked.length]),
    seen: [...kept, ...picked.map((b) => b.id)],
  };
}
