import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import { FORGE_SIZE, QR_FIELD_PX, QR_QUIET, buildForgePattern, finalGrid, qrModules } from './handoff-qr.component';

describe('handoff QR forge', () => {
  it('is never a QR size, so the decoration cannot be read as a code', () => {
    expect((FORGE_SIZE - 17) % 4).not.toBe(0);
  });

  it('draws three finder squares and leaves their separators light', () => {
    const n = FORGE_SIZE;
    const { on, fixed } = buildForgePattern(n, () => 0.9);
    const at = (r: number, c: number) => on[r * n + c];
    for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
      expect(at(r0, c0)).toBe(1);
      expect(at(r0 + 1, c0 + 1)).toBe(0);
      expect(at(r0 + 3, c0 + 3)).toBe(1);
      expect(fixed[(r0 + 3) * n + c0 + 3]).toBe(1);
    }
    expect(at(7, 7)).toBe(0);
    // rand() = 0.9 → every free data cell is light.
    expect(at(15, 15)).toBe(0);
    expect(fixed[15 * n + 15]).toBe(0);
  });
});

describe('handoff QR final frame', () => {
  it('copies the generator matrix', () => {
    const q = qrcode(0, 'M');
    q.addData('https://example.test/handoff#c=abc');
    q.make();
    const m = qrModules(q);
    expect(m.size).toBe(q.getModuleCount());
    expect(m.dark[0]).toBe(1);
    expect(m.dark[m.size + 1]).toBe(0);
  });

  it('sits on whole device pixels with the full quiet zone inside the field', () => {
    for (const dpr of [1, 1.25, 1.5, 2, 3]) {
      const devPx = Math.round(QR_FIELD_PX * dpr);
      for (const size of [29, 33, 37, 41]) {
        const { m, off } = finalGrid(devPx, size);
        expect(Number.isInteger(m)).toBe(true);
        expect(Number.isInteger(off)).toBe(true);
        expect(off).toBeGreaterThanOrEqual(QR_QUIET * m);
        expect(devPx - (off + size * m)).toBeGreaterThanOrEqual(QR_QUIET * m);
      }
    }
  });
});
