import { isEditionRecord } from '../news/patch-new-ships';
import { FPS_ARMOR_ATTACH_TYPES, type CodexKind, type CodexListRow } from './codex.service';
import { weaponSubGroupOf, weaponSuperGroupOf } from './codex-weapon-taxonomy';

/** What a record needs to be judged as new or known. */
export type NamedRecord = Pick<CodexListRow, 'nameLocalized' | 'classNameSlug'>;

/**
 * The row's real display name, or null when the extract carries none: no localised name,
 * an unresolved `@item_Name…` key, the game's "! … NOT FOUND !" marker, or the class name
 * itself. 4.10.3 brought dozens of such records (ship thrusters, cargo grids, unreleased
 * weapon tints) - shown as their key names, they flooded "neu in" (feedback #360).
 */
export function landingName(r: NamedRecord): string | null {
  const n = (r.nameLocalized ?? '').trim();
  if (!n || n.startsWith('@') || n.startsWith('!') || n.toLowerCase() === r.classNameSlug.toLowerCase()) return null;
  return n;
}

/** Display name used to spot the same entry listed under two class names. */
export function nameKey(r: NamedRecord): string {
  return (r.nameLocalized ?? r.classNameSlug).trim().toLowerCase();
}

/**
 * Drops the re-filed records: a class name new in this patch whose display name an entry
 * that is not new carries too. 5.0 filed the Caterpillar's Command Module a second time
 * (`DRAK_Command_Module_Collector_Industrial`), which made the old module "neu" (feedback
 * #569). The known record stays and stands for the name.
 */
export function withoutRefiled<T extends NamedRecord>(rows: readonly T[], added: ReadonlySet<string>, keyOf: (r: T) => string = nameKey): T[] {
  const known = new Set(rows.filter((r) => !added.has(r.classNameSlug)).map(keyOf));
  return rows.filter((r) => !added.has(r.classNameSlug) || !known.has(keyOf(r)));
}

const DISPLAY_COPY = /_Display$/i;

/**
 * One row per display name, first-occurrence order. The catalog carries showroom
 * copies (<Ship>_Display: same name, no hull skins) next to the flyable ship;
 * the flyable row represents the group, so the holotable finds its 3D hull and
 * the filmstrip does not show the ship twice.
 */
export function dedupeByName<T extends NamedRecord>(rows: readonly T[], keyOf: (r: T) => string = nameKey): T[] {
  const best = new Map<string, T>();
  for (const r of rows) {
    const k = keyOf(r);
    const cur = best.get(k);
    if (!cur || (DISPLAY_COPY.test(cur.classNameSlug) && !DISPLAY_COPY.test(r.classNameSlug))) best.set(k, r);
  }
  return [...best.values()];
}

type ScopedRecord = NamedRecord & Pick<CodexListRow, 'weaponClass' | 'attachType' | 'subType'>;

/**
 * The part of a kind a name is compared within. Weapons and items hold several Codex
 * categories: a new helmet is not "known" because a shirt or a poster has its name.
 */
function scopeOf(kind: CodexKind, r: ScopedRecord): string {
  if (kind === 'weapon') {
    const group = weaponSuperGroupOf(r);
    return !group || group.id === 'fps' ? (group?.id ?? '') : weaponSubGroupOf(group, r);
  }
  if (kind === 'item') return (FPS_ARMOR_ATTACH_TYPES as readonly string[]).includes(r.attachType ?? '') ? 'armor' : (r.attachType ?? '');
  return '';
}

/** The records a patch filed as new, sorted into what a reader calls new. Every recorded name is in one group. */
export interface PatchNew {
  /** Really new entries: the landing's "N neue …" and the index's `?fresh=new`. */
  added: string[];
  /** New editions of a hull that was already there (ships only: Wikelo specials). */
  editions: string[];
  /** No new entry: re-filed, a second record of the same entry, unnamed, or not in the default list. */
  dropped: string[];
}

/**
 * The one rule for "new in this patch". `recorded` = the class names the patch filed as new,
 * `rows` = their list rows plus the rows of the build that carry the same display names.
 */
export function sortPatchNew(kind: CodexKind, recorded: readonly string[], rows: readonly CodexListRow[]): PatchNew {
  const filed = new Set(recorded);
  const key = (r: CodexListRow) => `${scopeOf(kind, r)}|${nameKey(r)}`;
  const listed = rows.filter((r) => !r.isVariant && (kind === 'ship' || landingName(r) !== null));
  const kept = dedupeByName(withoutRefiled(listed, filed, key), key).filter((r) => filed.has(r.classNameSlug));
  const isEdition = (r: CodexListRow) => kind === 'ship' && isEditionRecord(r);
  const added = kept.filter((r) => !isEdition(r)).map((r) => r.classNameSlug);
  const editions = kept.filter(isEdition).map((r) => r.classNameSlug);
  const sorted = new Set([...added, ...editions]);
  return { added, editions, dropped: [...filed].filter((cn) => !sorted.has(cn)) };
}
