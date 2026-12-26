const NAMES_SHOWN = 8;

/** "A, B, C +12" */
export function shortNames(names: readonly string[]): string {
  const more = names.length - NAMES_SHOWN;
  return names.slice(0, NAMES_SHOWN).join(', ') + (more > 0 ? ` +${more}` : '');
}
