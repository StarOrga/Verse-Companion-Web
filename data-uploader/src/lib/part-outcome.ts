/**
 * How a run ended for the outlines or the 3D hulls, and what follows from it.
 * Kept out of the renderer so the rule can be tested.
 */

/**
 * `ok` = all of it is on the server; only that is recorded in the ledger.
 * `warn` = something could not be built, or the server refused it for good
 * (`http-refusal`). It fails the same way next time, so the run counts as an
 * attempt (`retry-limit`).
 * `held` = download, network, server, sign-in or cost gate: nothing is wrong
 * with the part itself, so the next start tries again without counting.
 */
export type PartOutcome = 'ok' | 'warn' | 'held';

/** Both at once is `held`: giving up would drop what was built and only waits for the server. */
export function partOutcome(run: { notBuilt: boolean; refused: boolean; notUploaded: boolean }): PartOutcome {
  if (run.notUploaded) return 'held';
  return run.notBuilt || run.refused ? 'warn' : 'ok';
}

/** Nothing needs the extract for this part any more: it landed, was not due, or was given up. */
export function partSettled(outcome: PartOutcome | 'skipped', gaveUp: boolean): boolean {
  return outcome === 'ok' || outcome === 'skipped' || gaveUp;
}
