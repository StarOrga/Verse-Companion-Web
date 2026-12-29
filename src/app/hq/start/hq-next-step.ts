/**
 * The Next-step card of HQ Start (HQ redesign round 4: "Next step sollte immer now sein, außer wenn now nix drin ist,
 * dannn inventory etc."). One card, one source, fixed order:
 *
 *  1. `now`      the game sends live data: where you are and what runs
 *  2. Storage    `empty` (nothing owned yet), else `stale` (a count is older than the stale limit), else `unplaced`
 *                (entries without a place)
 *  3. `plan`     an Operation with positions has no Einsätze yet
 *  4. `failed`   storage or planning could not be read: nothing is claimed about them
 *  5. `clear`    nothing to do: a calm state without a primary action
 *
 * Never a second candidate: the first source that has something wins, the others stay in their columns.
 */
export type HqNextStep =
  | { readonly kind: 'loading' }
  | { readonly kind: 'now'; readonly place: string | null; readonly system: string | null; readonly ship: string | null; readonly contract: string | null; readonly contracts: number }
  | { readonly kind: 'empty' }
  | { readonly kind: 'stale'; readonly days: number }
  | { readonly kind: 'unplaced'; readonly count: number }
  | { readonly kind: 'plan'; readonly id: string; readonly name: string }
  | { readonly kind: 'failed' }
  | { readonly kind: 'clear' };

export type HqNextStepKind = HqNextStep['kind'];

export interface HqNextStepInput {
  /** The game sends live data right now (`isGameLive`). */
  readonly live: boolean;
  /** Where the live state puts the player (already readable), null when unknown. */
  readonly place: string | null;
  readonly system: string | null;
  readonly ship: string | null;
  /** Names of the contracts the live state lists as running. */
  readonly contracts: readonly string[];
  /** Storage and planning have answered (loaded or failed): before that nothing but Now may be claimed. */
  readonly settled: boolean;
  /** Storage or planning failed to load. */
  readonly failed: boolean;
  /** Nothing owned yet: no ship and no stock entry. */
  readonly storageEmpty: boolean;
  /** Age in whole days of the oldest stale count; 0 = no count is stale. */
  readonly staleDays: number;
  /** Stock entries without a place. */
  readonly unplaced: number;
  /** The first active Operation that has positions but no Einsatz, null for none. */
  readonly operationWithoutEinsaetze: { readonly id: string; readonly name: string } | null;
}

export function hqNextStep(i: HqNextStepInput): HqNextStep {
  if (i.live) {
    return { kind: 'now', place: i.place, system: i.system, ship: i.ship, contract: i.contracts[0] ?? null, contracts: i.contracts.length };
  }
  if (!i.settled) return { kind: 'loading' };
  if (i.storageEmpty) return { kind: 'empty' };
  if (i.staleDays > 0) return { kind: 'stale', days: i.staleDays };
  if (i.unplaced > 0) return { kind: 'unplaced', count: i.unplaced };
  if (i.operationWithoutEinsaetze) return { kind: 'plan', ...i.operationWithoutEinsaetze };
  return { kind: i.failed ? 'failed' : 'clear' };
}

/** What the stale step offers as its one primary action. */
export type HqRecountAction = 'launch' | 'download' | 'manual';

/**
 * The app recounts the storage, so the stale step leads to it where that is possible: start it (`off`), download it
 * (`missing`). Where it is not - a device that cannot install a desktop app, a phone-wide window, or an app that
 * already runs and only waits for the game - the step leads to Storage, where the count is corrected by hand.
 */
export function hqRecountAction(appAction: 'download' | 'launch' | null, canInstall: boolean, narrow: boolean): HqRecountAction {
  if (!canInstall || narrow || !appAction) return 'manual';
  return appAction;
}
