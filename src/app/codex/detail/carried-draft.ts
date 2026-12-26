import { draftKey } from '../codex-loadout-draft';

/** What a carried sub-slot contributes to the aggregate stats: its payload, or nothing. */
export interface CarriedItem {
  kind: string | null;
  payload: unknown;
  ammoPayload: unknown;
}

/**
 * The occupants a mount carries, with the loadout DRAFT applied per sub-slot (`mount.gun`).
 *
 * The aggregate readers (the strip's EM / IR / power, the Damage panel) used to take a mount's
 * carried guns from the STOCK loadout even when the draft had swapped one, so the strip kept
 * the old EM while the callout already showed the new gun (round-7 E9). A swapped child gives
 * its draft item, an emptied child gives nothing, a still-hydrating swap gives nothing rather
 * than a stale number — the same rules a top-level port follows.
 *
 * A gun drafted into a sub-slot the stock mount leaves empty counts as well, and with an empty
 * `carried` (the mount itself was swapped, so its stock guns are gone) the drafted ones are all
 * there is. Port names are matched without case, as the page's other readers of a mount do.
 */
export function carriedWithDraft(
  topPort: string,
  carried: ReadonlyMap<string, string>,
  draft: ReadonlyMap<string, string | null>,
  stock: (className: string) => CarriedItem | null,
  swapped: (path: string, value: string) => CarriedItem | 'pending' | null,
): CarriedItem[] {
  const out: CarriedItem[] = [];
  const prefix = `${topPort}.`.toLowerCase();
  const drafted = new Map([...draft].filter(([path]) => path.toLowerCase().startsWith(prefix)).map((e) => [e[0].toLowerCase(), e]));
  const addDrafted = ([path, value]: [string, string | null]): void => {
    const item = value === null ? null : swapped(path, value);
    if (item && item !== 'pending') out.push(item);
  };
  for (const [childPort, className] of carried) {
    const key = draftKey(topPort, childPort).toLowerCase();
    const hit = drafted.get(key);
    if (hit) {
      drafted.delete(key);
      addDrafted(hit);
      continue;
    }
    const item = stock(className);
    if (item) out.push(item);
  }
  for (const hit of drafted.values()) addDrafted(hit);
  return out;
}
