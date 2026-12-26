// Empties one folder of a storage bucket, sub-folders included.
//
// `list` answers one level: files carry an id, a sub-folder is only a name with `id: null` and `remove` does
// nothing with it. Folders exist through their files, so an emptied one is gone from the next listing.

/** Most storage calls per run. Every run removes files for good, so a repeated one goes on where this one stopped. */
export const MAX_STORAGE_CALLS = 400;
const PAGE = 100;

type Failure = { message: string } | null;
export interface Bucket {
  list(path: string, opts: { limit: number }): PromiseLike<{ data: { name: string; id: string | null }[] | null; error: Failure }>;
  remove(paths: string[]): PromiseLike<{ data: unknown[] | null; error: Failure }>;
}

/** Removes everything below `root`. null = the folder is empty, otherwise why it is not. */
export async function emptyFolder(bucket: Bucket, root: string, maxCalls = MAX_STORAGE_CALLS): Promise<string | null> {
  const open = [root];
  for (let calls = 0; open.length > 0;) {
    if (calls >= maxCalls) return 'too many files for one run, delete again';
    const path = open[open.length - 1];
    calls++;
    const { data, error } = await bucket.list(path, { limit: PAGE });
    if (error) return error.message;
    if (!data?.length) {
      open.pop();
      continue;
    }
    const files = data.filter((e) => e.id !== null).map((e) => `${path}/${e.name}`);
    if (files.length) {
      calls++;
      const { data: gone, error: failed } = await bucket.remove(files);
      if (failed || !gone?.length) return failed?.message ?? 'nothing removed';
    }
    // This folder stays open and is read again after its sub-folders: the next page, or nothing.
    for (const e of data) if (e.id === null) open.push(`${path}/${e.name}`);
  }
  return null;
}
