import { describe, expect, it } from 'vitest';
import { fleetLayout } from './hq-fleet-layout';

/** Cells the layout covers: the lead is two rows tall on three columns and more, every card is when `tall`. */
function cells(l: ReturnType<typeof fleetLayout>, cols: number): number {
  return l.spans.reduce((n, s, i) => n + s * (l.tall || (i === 0 && cols > 2) ? 2 : 1), 0) + (l.tail ? (l.tall ? 2 : 1) : 0);
}

describe('fleetLayout (#552)', () => {
  it('one ship is one wide lead card beside the add tile', () => {
    expect(fleetLayout(1, 5, 3)).toEqual({ shown: 1, spans: [4], tall: true, tail: 'add' });
    expect(fleetLayout(2, 5, 3).spans).toEqual([2, 2]);
  });

  it('four ships on six columns still share one tall row', () => {
    expect(fleetLayout(4, 6, 3)).toEqual({ shown: 4, spans: [2, 1, 1, 1], tall: true, tail: 'add' });
  });

  it('ten ships fill five columns: lead, one wide card, the add tile last', () => {
    expect(fleetLayout(10, 5, 3)).toEqual({ shown: 10, spans: [2, 2, 1, 1, 1, 1, 1, 1, 1, 1], tall: false, tail: 'add' });
  });

  it('leaves no blank cell, whatever the stock and the width', () => {
    for (let cols = 2; cols <= 7; cols++) {
      for (let n = 1; n <= 40; n++) {
        for (const rows of [2, 3, Infinity]) {
          const l = fleetLayout(n, cols, rows);
          expect(cells(l, cols) % cols, `${n} ships, ${cols} columns, ${rows} rows`).toBe(0);
          expect(l.spans.length).toBe(l.shown);
          if (l.shown < n) expect(l.tail).toBe('more');
        }
      }
    }
  });
});
