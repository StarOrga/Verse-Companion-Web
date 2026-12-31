// Once a day the whole bucket is listed (about 30 calls for 28 000 objects) and the books in Postgres are made equal
// to it (storage_reconcile, migration 20261231140000). The same listing yields the size the quota gate reads and the
// diagnostic logs past their retention, so neither has to list on its own. Only with B2; R2 has no books.

import { deleteObject, listBucket, type R2Config } from '../ingest-skins/_r2.ts';
import { DIAG_PREFIX, DIAG_RETENTION_DAYS, isExpired } from './diag-key.ts';

const BOOK_PREFIX = 'ship-skins/';

export interface StorageCheck { bytes: number; objects: number; gone: number; added_or_fixed: number; purged: number }

export async function checkStorage(
  cfg: R2Config,
  reconcile: (args: { p_objects: Record<string, number>; p_bytes: number; p_count: number; p_started: string }) => Promise<{ gone: number; added_or_fixed: number }>,
  now = new Date(),
): Promise<StorageCheck> {
  const all = await listBucket(cfg, '');
  // An empty answer would wipe the books; a bucket in use is never empty.
  if (!all.length) throw new Error('storage check: the bucket came back empty');
  const booked: Record<string, number> = {};
  let bytes = 0;
  let purged = 0;
  for (const o of all) {
    bytes += o.size;
    if (o.key.startsWith(BOOK_PREFIX)) booked[o.key] = o.size;
    else if (o.key.startsWith(DIAG_PREFIX) && isExpired(o.key, now, DIAG_RETENTION_DAYS)) {
      await deleteObject(cfg, o.key);
      purged++;
    }
  }
  const diff = await reconcile({ p_objects: booked, p_bytes: bytes, p_count: all.length, p_started: now.toISOString() });
  return { bytes, objects: all.length, gone: diff.gone, added_or_fixed: diff.added_or_fixed, purged };
}
