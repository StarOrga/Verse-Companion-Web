import { describe, expect, it } from 'vitest';
import { partOutcome, partSettled } from '../src/lib/part-outcome.js';

describe('partSettled', () => {
  it('keeps the extract while the outlines or hulls are open', () => {
    const open = [partOutcome({ notBuilt: true, refused: false, notUploaded: false }), partOutcome({ notBuilt: false, refused: false, notUploaded: true })];
    expect(open).toEqual(['warn', 'held']);
    for (const outcome of open) expect(partSettled(outcome, false)).toBe(false);
  });

  it('lets it go once the part landed, was not due, or was given up', () => {
    expect(partSettled('ok', false)).toBe(true);
    expect(partSettled('skipped', false)).toBe(true);
    expect(partSettled('warn', true)).toBe(true);
  });
});
