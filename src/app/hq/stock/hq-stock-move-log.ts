import type { HqInventoryRemovalRow } from '../data/hq-db.types';

/**
 * The Load log line of a stock move (migration 20261130100000_hq_inventory_log_moves.sql): a row of
 * `hq_inventory_removals` with `kind = 'move'`, `location` = the place the amount went TO and `from_location` = the
 * place it left. "Zuletzt aufgebraucht" and the additions filter by their own kinds, so a move counts as neither.
 */
export const MOVE_LOG_KIND = 'move';

/** A log row as the database returns it once the migration is applied. */
type LogRow = Omit<HqInventoryRemovalRow, 'kind'> & { kind: string; from_location?: string | null };

export function isMoveLogRow(row: { kind: string }): boolean {
  return row.kind === MOVE_LOG_KIND;
}

/** One move for the Load log, newest first. */
export interface MoveLine {
  readonly key: string;
  readonly at: string;
  readonly from: string;
  readonly to: string;
  readonly name: string;
  readonly className: string | null;
  readonly qty: number;
  readonly unit: 'pcs' | 'scu';
}

/** The move lines among the loaded log rows. A row without its from place (never written by this app) is left out. */
export function moveLines(rows: readonly LogRow[]): MoveLine[] {
  const out: MoveLine[] = [];
  for (const m of rows) {
    const from = m.from_location;
    if (!isMoveLogRow(m) || !from) continue;
    out.push({ key: `v:${m.id}`, at: m.at, from, to: m.location, name: m.name, className: m.class_name, qty: Number(m.qty), unit: m.unit });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
}

/**
 * True when the database refused the move line because it does not know it yet: PostgREST has no `from_location`
 * column in its schema cache (PGRST204), Postgres has no such column (42703) or the `kind` check has no `move`
 * (23514, check_violation).
 */
export function isMoveLineUnknown(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'PGRST204' || code === '42703' || code === '23514';
}
