import { materialById, materialsOf, methodById, refineryById, unitOf } from './work-order-reference';
import { MAX_AUEC, WorkOrderKind, WorkOrderLine } from './work-order.types';

/**
 * A new work order filled from its address: `/hq/mining/new?kind=ship&refinery=arc-l1&method=dinyx&started=...&minutes=84
 * &fee=1200&lines=quantanium:32,gold:4.5&einsatz=<uuid>` (contract: docs/contracts/industry-session.md, part A). The
 * desktop app and the pages under /hq/mining build it, the form of a new order reads it once. Pure.
 *
 * Every value is checked like a typed one: an unknown id or a number out of range is left out, without an error.
 */
export interface WorkOrderPrefill {
  readonly kind: WorkOrderKind;
  readonly refineryId: string | null;
  readonly methodId: string | null;
  /** When the job was handed in (ISO); null = now, on save. */
  readonly startedAt: string | null;
  readonly minutes: number | null;
  readonly fee: number | null;
  /** In the unit of the kind: SCU, or cSCU for gems. */
  readonly lines: readonly WorkOrderLine[];
  readonly einsatzId: string | null;
}

export const PREFILL_PARAMS = ['kind', 'refinery', 'method', 'started', 'minutes', 'fee', 'lines', 'einsatz'] as const;
export const PREFILL_MAX_LINES = 20;
export const PREFILL_MAX_MINUTES = 20_160;
/** A job started longer ago than this was collected long since; a start in the future is a typing error. */
const MAX_AGE_MS = 60 * 24 * 60 * 60_000;
const FUTURE_MS = 5 * 60_000;
const MAX_SCU = 1_000_000;

const KINDS: readonly WorkOrderKind[] = ['ship', 'roc', 'fps', 'salvage'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function whole(raw: string | null, min: number, max: number): number | null {
  const n = raw !== null && /^\d{1,16}$/.test(raw) ? Number(raw) : NaN;
  return n >= min && n <= max ? n : null;
}

/** The address of a new order as a prefill; null when it carries no value at all. */
export function readPrefill(params: { get(name: string): string | null }, now: number = Date.now()): WorkOrderPrefill | null {
  const kindRaw = params.get('kind') as WorkOrderKind | null;
  const kind = kindRaw && KINDS.includes(kindRaw) ? kindRaw : 'ship';
  const allowed = new Set(materialsOf(kind).map((m) => m.id));
  const gems = unitOf(kind) === 'cscu';
  const lines: WorkOrderLine[] = [];
  for (const part of (params.get('lines') ?? '').split(',').slice(0, PREFILL_MAX_LINES)) {
    const [id, amount] = part.split(':');
    const scu = /^\d{1,7}(?:\.\d{1,2})?$/.test(amount ?? '') ? Number(amount) : 0;
    if (!allowed.has(id) || !(scu > 0) || scu > MAX_SCU) continue;
    lines.push({ materialId: id, qty: gems ? Math.round(scu * 100) : scu });
  }
  const started = Date.parse(params.get('started') ?? '');
  const refinery = refineryById(params.get('refinery'));
  const method = methodById(params.get('method'));
  const einsatz = params.get('einsatz');
  const fill: WorkOrderPrefill = {
    kind,
    refineryId: refinery?.id ?? null,
    methodId: method?.id ?? null,
    startedAt: Number.isFinite(started) && started <= now + FUTURE_MS && started >= now - MAX_AGE_MS ? new Date(Math.min(started, now)).toISOString() : null,
    minutes: whole(params.get('minutes'), 1, PREFILL_MAX_MINUTES),
    fee: whole(params.get('fee'), 0, MAX_AUEC),
    lines,
    einsatzId: einsatz && UUID.test(einsatz) ? einsatz : null,
  };
  return PREFILL_PARAMS.some((p) => params.get(p) !== null) ? fill : null;
}

/** The query parameters that fill a new order; only what is known, amounts in SCU with at most two decimals. */
export function prefillParams(fill: Partial<Omit<WorkOrderPrefill, 'lines'>> & { readonly lines?: readonly { readonly materialId: string; readonly scu: number }[] }): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = (fill.lines ?? []).filter((l) => l.scu > 0 && materialById(l.materialId)).slice(0, PREFILL_MAX_LINES);
  if (fill.kind) out['kind'] = fill.kind;
  if (fill.refineryId) out['refinery'] = fill.refineryId;
  if (fill.methodId) out['method'] = fill.methodId;
  if (fill.startedAt) out['started'] = fill.startedAt;
  if (fill.minutes) out['minutes'] = String(Math.round(fill.minutes));
  if (fill.fee) out['fee'] = String(Math.round(fill.fee));
  if (lines.length) out['lines'] = lines.map((l) => `${l.materialId}:${Number(l.scu.toFixed(2))}`).join(',');
  if (fill.einsatzId) out['einsatz'] = fill.einsatzId;
  return out;
}
