/** How the ship pictures of the Storage stand: one lead card, the others around it, no blank cell at the end. */
export interface FleetLayout {
  /** How many ships are drawn; the rest is behind the "all ships" tile. */
  readonly shown: number;
  /** Columns each drawn ship takes, lead first. */
  readonly spans: readonly number[];
  /** Few ships: every card stands two rows tall, side by side. Otherwise only the lead does. */
  readonly tall: boolean;
  /** The last cell: a tile that adds a ship, a tile that leads to all of them, or nothing (the ships fill the row). */
  readonly tail: 'add' | 'more' | null;
}

/** Fewest columns a lead card can stand two wide beside the others in. */
const WIDE_COLS = 4;
/** Up to this many ships share one tall row on a wide page; on more columns as many as leave room for a wide lead. */
const FEW = 3;

/**
 * `cols` columns, at most `rows` rows (`Infinity` = every ship). The lead takes 2 x 2 cells (on two columns the full
 * width of the first row); cells left over in the last row go to the first cards after it, the very last one to the
 * add tile, so a stock of ten ships reads as a finished picture as well as one of forty.
 */
export function fleetLayout(ships: number, cols: number, rows: number): FleetLayout {
  if (ships <= 0) return { shown: 0, spans: [], tall: false, tail: null };
  if ((cols >= WIDE_COLS && ships <= Math.max(FEW, cols - 2)) || (cols === 3 && ships === 1)) {
    const add = ships < cols;
    const spans = Array.from({ length: ships }, () => 1);
    for (let free = cols - ships - (add ? 1 : 0), i = 0; free > 0; free--, i = (i + 1) % ships) spans[i]++;
    return { shown: ships, spans, tall: true, tail: add ? 'add' : null };
  }
  const lead = cols > 2 ? 4 : 2;
  const room = rows * cols;
  const all = ships - 1 + lead <= room;
  const shown = all ? ships : room - lead;
  const spans = Array.from({ length: shown }, (_, i) => (i === 0 ? 2 : 1));
  if (!all) return { shown, spans, tall: false, tail: 'more' };
  const free = (cols - ((shown - 1 + lead) % cols)) % cols;
  for (let i = 1; i < free && i < shown; i++) spans[i] = 2;
  return { shown, spans, tall: false, tail: free > 0 ? 'add' : null };
}
