/**
 * Read and parse many small JSON files, several at a time, in the order given.
 *
 * An extract holds one file per entity: 21,774 items on LIVE 5.0.0. Read one
 * after the other each file waited its own turn on the disk and the virus
 * scanner, 18.4 ms per file against 0.86 ms with 32 at once (measured
 * 2026-12-30), which was minutes of the Codex upload with nothing on the wire.
 *
 * A file that cannot be read or parsed is reported and left out.
 */
export const READ_AT_ONCE = 32;

export async function readJsonFiles(
  names: readonly string[],
  read: (name: string) => Promise<string>,
  onSkip: (name: string, err: Error) => void,
  atOnce = READ_AT_ONCE,
): Promise<Record<string, unknown>[]> {
  const slots = new Array<Record<string, unknown> | undefined>(names.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < names.length) {
      const i = next++;
      const name = names[i]!;
      try {
        slots[i] = JSON.parse(await read(name)) as Record<string, unknown>;
      } catch (e) {
        onSkip(name, e instanceof Error ? e : new Error(String(e)));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, atOnce), names.length) }, worker));
  return slots.filter((x): x is Record<string, unknown> => x !== undefined);
}
