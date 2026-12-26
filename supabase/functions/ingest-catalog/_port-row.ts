// Item ports (hardpoints) of one upload slice. Unit tested in _port-row.test.mjs.
//
// Accepted column set, pinned here: an extractor that grows a new field cannot
// accidentally reach the table (and a typo'd key surfaces as a dropped value
// instead of a 400 for the whole batch). `helper_name` / `position` / `rotation`
// are the hardpoint coordinates added by migration 20260726220000, optional in
// both directions (see the `ports` op).
export const PORT_COLUMNS = [
  'build_id', 'channel', 'patch_version', 'build_number',
  'parent_class_name', 'parent_kind', 'port_name',
  'min_size', 'max_size', 'types', 'flags', 'port_index',
  'helper_name', 'position', 'rotation',
] as const;
const PORT_TRANSFORM_COLUMNS = ['helper_name', 'position', 'rotation'] as const;

/**
 * What makes a port the same port: its place in the parent's own list. The
 * uploader numbers each parent's `itemPorts` from 0 and the extractor writes one
 * file per class name and kind, so the key is unique within a build
 * (unique index of migration 20261226230000).
 */
export const PORT_CONFLICT = 'build_id,parent_class_name,parent_kind,port_index';

type Row = Record<string, unknown>;

export function sanitizePortRow(row: Row): Row {
  const out: Row = {};
  for (const key of PORT_COLUMNS) {
    if (row[key] !== undefined) out[key] = row[key];
  }
  return out;
}

/** The slice ready to write: pinned columns, one row per key (the last wins; Postgres refuses a key twice in one upsert). */
export function portRows(rows: Row[]): Row[] {
  const byKey = new Map<string, Row>();
  for (const raw of rows) {
    const row = sanitizePortRow(raw);
    row.port_index ??= 0; // the column default, spelled out so the key is complete
    byKey.set(JSON.stringify([row.build_id, row.parent_class_name, row.parent_kind, row.port_index]), row);
  }
  return [...byKey.values()];
}

export function stripTransform(row: Row): Row {
  const out = { ...row };
  for (const key of PORT_TRANSFORM_COLUMNS) delete out[key];
  return out;
}

/** True when Postgres rejected the write because a transform column is absent. */
export function isMissingTransformColumn(error: unknown): boolean {
  const e = error as { code?: string; message?: string };
  const msg = (e?.message ?? '').toLowerCase();
  const missingColumn = e?.code === 'PGRST204' || e?.code === '42703' ||
    msg.includes('could not find') || msg.includes('does not exist') ||
    msg.includes('column');
  return missingColumn && PORT_TRANSFORM_COLUMNS.some((c) => msg.includes(c));
}

type WriteError = { code?: string; message?: string } | null;

export interface PortTable {
  upsert(rows: Row[], opts: { onConflict: string }): PromiseLike<{ error: WriteError }>;
  insert(rows: Row[]): PromiseLike<{ error: WriteError }>;
}

/**
 * Writes one slice so that sending it again changes nothing: the uploader
 * repeats a slice after a lost answer and after a resume, and a plain insert
 * then showed every hardpoint of it twice. A project without the unique index
 * (42P10) still takes the insert, one without the transform columns the row
 * without them. Throws on every other error.
 */
export async function writePorts(table: () => PortTable, rows: Row[]): Promise<{ inserted: number; degraded?: string }> {
  const write = async (batch: Row[]): Promise<WriteError> => {
    const { error } = await table().upsert(batch, { onConflict: PORT_CONFLICT });
    return error?.code === '42P10' ? (await table().insert(batch)).error : error;
  };
  const clean = portRows(rows);
  const error = await write(clean);
  if (!error) return { inserted: clean.length };
  if (!isMissingTransformColumn(error)) throw error;
  const legacy = clean.map(stripTransform);
  const retry = await write(legacy);
  if (retry) throw retry;
  return { inserted: legacy.length, degraded: 'no_transform_columns' };
}
