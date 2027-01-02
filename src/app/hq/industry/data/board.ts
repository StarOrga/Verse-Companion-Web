import type { WorkOrderKind, WorkOrderLine, WorkOrderStatus } from '../../mining/data/work-order.types';

/**
 * The refinery board: "what lies where, and when is it ready?" One list out of the reader's own crew work orders and
 * the jobs of the shared sessions he is in. The same job may stand in both: the own order wins, it is the one he can
 * change. Only the run time typed at the terminal counts here; the desktop app also hears the game's own message. Pure.
 */
const MIN = 60_000;
/** Typed start times of the same job differ by the walk from the terminal to the keyboard. */
const SAME_START_MS = 15 * MIN;

/** The fields of an order the board reads (own or shared). */
export interface BoardOrder {
  readonly id: string;
  readonly name: string;
  readonly kind: WorkOrderKind;
  readonly status: WorkOrderStatus;
  readonly refineryId: string | null;
  readonly methodId: string | null;
  readonly refineStartedAt: string | null;
  readonly refineMinutes: number;
  readonly lines: readonly WorkOrderLine[];
}
/** A refinery job somebody put into a shared session. */
export interface BoardJob {
  readonly id: string;
  readonly sessionId: string;
  readonly by: string;
  readonly refineryId: string | null;
  readonly methodId: string | null;
  readonly startedAt: string;
  readonly minutes: number | null;
  readonly lines: readonly { readonly materialId: string; readonly scu: number }[];
  readonly done: boolean;
}

export type BoardState = 'ready' | 'running' | 'open' | 'collected';
export interface BoardRow {
  readonly key: string;
  readonly origin: 'own' | 'shared' | 'session';
  /** Order id for `own` and `shared`, session id for `session`. */
  readonly ref: string;
  /** Name of the order, or who put the job into the session. */
  readonly label: string;
  readonly refineryId: string | null;
  readonly methodId: string | null;
  readonly lines: readonly WorkOrderLine[];
  readonly state: BoardState;
  /** When it is ready (ms); null = no run time was typed. */
  readonly endMs: number | null;
  readonly leftMs: number | null;
  /** 0 to 1 while it runs. */
  readonly progress: number | null;
}

const ms = (iso: string | null): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

interface Draft extends Omit<BoardRow, 'state' | 'leftMs' | 'progress' | 'endMs'> {
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly collected: boolean;
  readonly saidReady: boolean;
}

function ofOrder(o: BoardOrder, origin: 'own' | 'shared'): Draft[] {
  // Gems and raw salvage never went to a refinery.
  if (!o.refineStartedAt && o.status !== 'refining' && o.status !== 'ready') return [];
  const startMs = ms(o.refineStartedAt);
  return [{
    key: `${origin}:${o.id}`,
    origin,
    ref: o.id,
    label: o.name,
    refineryId: o.refineryId,
    methodId: o.methodId,
    lines: o.lines,
    startMs,
    endMs: startMs !== null && o.refineMinutes > 0 ? startMs + o.refineMinutes * MIN : null,
    collected: o.status === 'collected' || o.status === 'sold' || o.status === 'paid',
    saidReady: o.status === 'ready',
  }];
}

function ofJob(j: BoardJob): Draft {
  const startMs = ms(j.startedAt);
  return {
    key: `session:${j.sessionId}:${j.id}`,
    origin: 'session',
    ref: j.sessionId,
    label: j.by,
    refineryId: j.refineryId,
    methodId: j.methodId,
    lines: j.lines.map((l) => ({ materialId: l.materialId, qty: l.scu })),
    startMs,
    endMs: startMs !== null && j.minutes ? startMs + j.minutes * MIN : null,
    collected: j.done,
    saidReady: false,
  };
}

/** The same refinery job, once as an order and once in a session. */
function isSame(a: Draft, b: Draft): boolean {
  return a.refineryId !== null && a.refineryId === b.refineryId && a.startMs !== null && b.startMs !== null && Math.abs(a.startMs - b.startMs) <= SAME_START_MS;
}

const RANK: Readonly<Record<BoardState, number>> = { ready: 0, running: 1, open: 2, collected: 3 };

/** Ready first, then the next one to be ready, collected last (newest first). */
export function refineryBoard(own: readonly BoardOrder[], shared: readonly BoardOrder[], jobs: readonly BoardJob[], now: number = Date.now()): BoardRow[] {
  const rows = own.flatMap((o) => ofOrder(o, 'own'));
  for (const draft of [...shared.flatMap((o) => ofOrder(o, 'shared')), ...jobs.map(ofJob)]) {
    if (!rows.some((r) => r.origin !== draft.origin && isSame(r, draft))) rows.push(draft);
  }
  return rows
    .map(({ startMs, collected, saidReady, ...row }): BoardRow => {
      const { endMs } = row;
      const state: BoardState = collected ? 'collected' : saidReady || (endMs !== null && endMs <= now) ? 'ready' : endMs === null ? 'open' : 'running';
      const runs = state === 'running' && endMs !== null && startMs !== null;
      return { ...row, state, leftMs: runs ? endMs - now : null, progress: runs ? Math.min(1, Math.max(0, (now - startMs) / (endMs - startMs))) : null };
    })
    .sort((a, b) =>
      RANK[a.state] - RANK[b.state] ||
      (a.state === 'collected' ? (b.endMs ?? 0) - (a.endMs ?? 0) : (a.endMs ?? Infinity) - (b.endMs ?? Infinity)) ||
      a.key.localeCompare(b.key));
}

/** The rows by station, in the order of the board. */
export function byStation(rows: readonly BoardRow[]): { refineryId: string | null; rows: BoardRow[] }[] {
  const groups = new Map<string, { refineryId: string | null; rows: BoardRow[] }>();
  for (const row of rows) {
    const key = row.refineryId ?? '';
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { refineryId: row.refineryId, rows: [row] });
  }
  return [...groups.values()];
}
