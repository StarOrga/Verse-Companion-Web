import { describe, expect, it } from 'vitest';
import { CARRY_MAX_AGE_MS, carriedLimits, carryOnQuit } from '../src/lib/update-carry.js';
import { SettingsStore } from '../src/lib/settings-store.js';

const full = { cpuPct: 80, preset: 'full' } as unknown as Parameters<typeof carryOnQuit>[0]['limits'];
const quit = { updateStaged: true, runOpen: true, limits: full, version: '0.91.1', now: 1000 };

describe('update carry', () => {
  it('writes the limits down only when an update interrupts a run', () => {
    expect(carryOnQuit(quit)).toEqual({ limits: full, fromVersion: '0.91.1', at: 1000 });
    expect(carryOnQuit({ ...quit, updateStaged: false })).toBeNull();
    expect(carryOnQuit({ ...quit, runOpen: false })).toBeNull();
  });

  it('gives them back to the next version, for half a day', () => {
    const carry = carryOnQuit(quit);
    expect(carriedLimits(carry, '0.91.2', 2000)).toEqual(full);
    expect(carriedLimits(carry, '0.91.1', 2000)).toBeNull();
    expect(carriedLimits(carry, '0.91.2', 1000 + CARRY_MAX_AGE_MS + 1)).toBeNull();
    expect(carriedLimits(carry, '0.91.2', 500)).toBeNull();
    expect(carriedLimits(undefined, '0.91.2', 2000)).toBeNull();
  });

  it('survives the settings file, and a broken entry is dropped', () => {
    let text: string | null = null;
    const io = { read: () => text, write: (t: string) => void (text = t) };
    const open = () => new SettingsStore(io, () => 'id');
    open().patch({ updateCarry: { limits: full, fromVersion: '1', at: 5 } });
    expect(open().load().updateCarry).toEqual({ limits: full, fromVersion: '1', at: 5 });
    text = text!.replace('"at":5', '"at":"x"');
    expect(open().load().updateCarry).toBeUndefined();
    open().patch({ updateCarry: undefined });
    expect(text).not.toContain('updateCarry');
  });
});
