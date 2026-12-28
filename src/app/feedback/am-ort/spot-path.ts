/**
 * The spot label as a path for the bubble's one-line context (#530).
 *
 * `captureLine` joins regions and the element with " › ", e.g.
 * "Verse › Karte › Button „Stanton“". The bubble shows it on one line: when the
 * room runs out, the first segment (where in general) and the last one (which
 * exact element) stay and the middle collapses to "…" — the CSS does the
 * cutting, this only splits. A " › " inside a quoted name („…“ / "…") is part of
 * the name, not a separator.
 */
export interface SpotPath {
  /** Outermost segment (page / area). */
  head: string;
  /** Everything between, joined again with " › "; empty for one or two segments. */
  middle: string;
  /** Innermost segment (the element); empty when the label has one segment only. */
  tail: string;
}

export const SPOT_PATH_SEPARATOR = ' › ';

export function splitSpotPath(label: string): SpotPath {
  const parts = segments(label.trim());
  if (parts.length <= 1) return { head: parts[0] ?? '', middle: '', tail: '' };
  return {
    head: parts[0],
    middle: parts.slice(1, -1).join(SPOT_PATH_SEPARATOR),
    tail: parts[parts.length - 1],
  };
}

/** Quote marks of the translated names: de „…“, en “…”, fr «…», plain "…". */
const OPEN = '„“«"';
const CLOSE = '“”»"';

function segments(label: string): string[] {
  const out: string[] = [];
  let quoted = false;
  let start = 0;
  for (let i = 0; i < label.length; i++) {
    const c = label[i];
    if (quoted ? CLOSE.includes(c) : OPEN.includes(c)) {
      quoted = !quoted;
      continue;
    }
    if (!quoted && label.startsWith(SPOT_PATH_SEPARATOR, i)) {
      out.push(label.slice(start, i).trim());
      start = i + SPOT_PATH_SEPARATOR.length;
      i = start - 1;
    }
  }
  out.push(label.slice(start).trim());
  return out.filter((s) => s.length > 0);
}
