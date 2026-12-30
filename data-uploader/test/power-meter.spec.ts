import { describe, expect, it } from 'vitest';
import { PowerMeter, powerProps } from '../src/lib/power-meter.js';
import type { PresetId, ResourceLimits, ResourceSample } from '../src/lib/resource-limits.js';

const limits = (cpuPct: number) => ({ cpuPct, gpuPct: 0, ramMb: 4000 }) as unknown as ResourceLimits;
const sample = (cpuRunPct: number, over: Partial<ResourceSample> = {}) =>
  ({ running: true, cpuRunPct, cpuTotalPct: 50, heldBack: 0, ramRunMb: 500, ...over }) as unknown as ResourceSample;

function run(s: ResourceSample, cpuPct = 80, preset: PresetId | null = 'full', n = 20, cores = 12) {
  const m = new PowerMeter(cores);
  for (let i = 0; i < n; i++) m.add(s, limits(cpuPct), preset);
  return m.summary();
}

describe('PowerMeter', () => {
  it('says nothing about a step too short to measure', () => {
    expect(run(sample(10), 80, 'full', 3)).toBeNull();
    expect(run(sample(10, { running: false }))).toBeNull();
    expect(powerProps(null)).toEqual({});
  });

  it.each([
    ['cpu_limit', sample(75)],
    ['disk_limit', sample(20, { heldBack: 0.5 })],
    ['pc_busy', sample(5, { cpuTotalPct: 100 })],
    ['single_thread', sample(8.3)],
    ['waiting', sample(1)],
    ['partly_parallel', sample(30)],
  ])('names %s as what held the step back', (why, s) => {
    expect(run(s)?.limitedBy).toBe(why);
  });

  it('reports the preset of most of the step, not the last one', () => {
    const m = new PowerMeter(12);
    for (let i = 0; i < 90; i++) m.add(sample(14), limits(15), 'gaming');
    for (let i = 0; i < 10; i++) m.add(sample(70), limits(80), 'full');
    expect(m.summary()).toMatchObject({ preset: 'gaming', limitChanges: 1, cpuLimitPct: 21.5 });
  });
});
