import { describe, expect, it } from 'vitest';
import {
  FINDING_METRIC,
  ItemStats,
  LogGroups,
  MAX_FINDINGS,
  buildFindingMetric,
  emptyHistory,
  findingsOf,
  median,
  parseHistory,
  remember,
  templateOf,
  type StepReport,
} from '../src/lib/run-insights.js';
import type { PowerSummary } from '../src/lib/power-meter.js';

const item = (name: string, ms: number, more: Record<string, unknown> = {}) => ({
  type: 'item',
  kind: 'silhouette_item',
  name,
  ms,
  ...more,
});

const power = (over: Partial<PowerSummary> = {}): PowerSummary => ({
  preset: 'full',
  limitChanges: 0,
  cpuLimitPct: 80,
  cpuUsedPct: 60,
  cpuShareOfLimitPct: 75,
  pcCpuPct: 70,
  heldBackPct: 0,
  gpuUsedPct: null,
  ramUsedMb: 900,
  limitedBy: 'cpu_limit',
  ...over,
});

function step(over: Partial<StepReport> = {}): StepReport {
  return {
    phase: 'silhouette_build',
    ok: true,
    durationMs: 60_000,
    items: new ItemStats(),
    logs: new LogGroups(),
    power: power(),
    ...over,
  };
}

const kinds = (r: StepReport, h = emptyHistory()) => findingsOf(r, h).map((f) => f.finding);

describe('ItemStats', () => {
  it('ignores anything but a well-formed item', () => {
    const s = new ItemStats();
    s.add({ type: 'log' });
    s.add(item('C:\\Users\\x', 500));
    s.add(item('A', Number.NaN));
    s.add({ type: 'item', kind: 'ship', name: 'AEGS_Gladius', ms: '5' });
    expect(s.built).toBe(0);
    expect(s.counts()).toEqual({});
  });

  it('names the step that took the most time', () => {
    const s = new ItemStats();
    s.add(item('A', 1000, { steps: { convert: 700, trace: 200 } }));
    s.add(item('B', 3000, { steps: { convert: 2000, trace: 900 } }));
    expect(s.counts()).toMatchObject({
      built: 2,
      item_median_ms: 2000,
      item_max_ms: 3000,
      top_step: 'convert',
      top_step_pct: 68,
    });
    expect(s.slowest()[0]?.item).toMatchObject({ name: 'B', step: 'convert', stepMs: 2000 });
  });

  it('keeps the slowest of thousands', () => {
    const s = new ItemStats();
    for (let i = 0; i < 5000; i++) s.add(item(`I_${i}`, i));
    expect(s.built).toBe(5000);
    expect(s.slowest()[0]?.item.name).toBe('I_4999');
    expect(s.slowest().length).toBeLessThanOrEqual(60);
  });
});

describe('templateOf', () => {
  it('takes names, numbers and paths out', () => {
    expect(templateOf('AEGS_Reclaimer: 12.5 m, 3 parts')).toBe('<name>: # m, # parts');
    expect(templateOf('failed C:\\Users\\Someone\\x.glb')).not.toContain('Someone');
  });

  it('reads a list of names as one, however long', () => {
    expect(templateOf('no model: AEGS_A, AEGS_B')).toBe(templateOf('no model: AEGS_A, AEGS_B, AEGS_C'));
  });
});

describe('LogGroups', () => {
  it('counts one wording once and puts errors first', () => {
    const g = new LogGroups();
    for (const n of ['AEGS_A', 'AEGS_B', 'AEGS_C']) g.add({ type: 'log', level: 'warn', message: `${n}: no mesh` });
    g.add({ type: 'log', level: 'info', message: 'fine' });
    g.add({ type: 'error', message: 'disk is full' });
    expect(g.list().map((x) => [x.level, x.count])).toEqual([['error', 1], ['warn', 3]]);
    expect(g.list()[1]?.example).toBe('AEGS_A');
    expect(g.counts()).toEqual({ warnings: 3, errors: 1, warning_kinds: 2 });
  });

  it('names the game file a part warning is about, and counts all its timeouts as one wording', () => {
    const g = new LogGroups();
    for (const [part, s] of [['srvl/m_srvl_helmet_01_06.cdf', 612], ['syfb/syfb_flightsuit_helmet_01.cdf', 1804]] as const) {
      g.add({ type: 'log', level: 'warn', message: `  part Data/Objects/Characters/Human/male_v7/armor/${part}: ConverterTimeout: timed out after ${s} s (3 s of CPU)` });
    }
    expect(g.list()).toEqual([
      { level: 'warn', count: 2, example: 'm_srvl_helmet_01_06', template: 'part <path>: ConverterTimeout: timed out after # s (# s of CPU)' },
    ]);
  });
});

describe('findingsOf', () => {
  it('finds the one outline that took far longer than its kind', () => {
    const r = step();
    for (let i = 0; i < 20; i++) r.items.add(item(`I_${i}`, 1000));
    r.items.add(item('AEGS_Slow', 90_000, { steps: { trace: 80_000 } }));
    expect(findingsOf(r, emptyHistory())).toEqual([
      expect.objectContaining({
        finding: 'slow_item',
        subject: 'AEGS_Slow',
        usual_ms: 1000,
        factor: 90,
        usual_from: 'this_run',
        reason: 'trace',
      }),
    ]);
  });

  it('measures an object that is always slow against itself from then on', () => {
    const r = step();
    for (let i = 0; i < 20; i++) r.items.add(item(`I_${i}`, 1000));
    r.items.add(item('AEGS_Slow', 90_000));
    const h = remember(r, emptyHistory(), 1);
    expect(kinds(r, h)).toEqual([]);
    const worse = step();
    worse.items.add(item('AEGS_Slow', 300_000));
    expect(findingsOf(worse, h)[0]).toMatchObject({ finding: 'slow_item', usual_ms: 90_000, usual_from: 'last_run' });
  });

  it('compares a step with its own runs on the same preset only', () => {
    let h = emptyHistory();
    for (let i = 0; i < 3; i++) h = remember(step({ durationMs: 600_000 }), h, i);
    const slow = step({ durationMs: 1_200_000 });
    expect(findingsOf(slow, h)[0]).toMatchObject({ finding: 'slow_step', usual_ms: 600_000, factor: 2 });
    expect(kinds({ ...slow, power: power({ preset: 'gaming', cpuLimitPct: 15 }) }, h)).toEqual([]);
    expect(kinds({ ...slow, ok: false }, h)).toEqual([]);
  });

  it('says that allowed power stayed unused, and why', () => {
    const r = step({ durationMs: 3_600_000, power: power({ cpuShareOfLimitPct: 9, limitedBy: 'pc_busy' }) });
    expect(findingsOf(r, emptyHistory())).toEqual([
      { finding: 'power_unused', item_ms: 3_600_000, reason: 'pc_busy' },
    ]);
  });

  it('names work that brought nothing new', () => {
    const r = step({ fresh: 0 });
    for (let i = 0; i < 150; i++) r.items.add(item(`I_${i}`, 900));
    expect(findingsOf(r, emptyHistory())[0]).toMatchObject({ finding: 'repeat_work', count: 150, item_ms: 135_000 });
    expect(kinds({ ...r, fresh: 100 })).toEqual([]);
  });

  it('names packages built again to the same files, from an interrupted step too', () => {
    const r = step({ phase: 'skin_build', ok: false });
    for (let i = 0; i < 120; i++) r.items.add(item(`W_${i}`, 2000, { fresh: 0 }));
    for (let i = 0; i < 10; i++) r.items.add(item(`N_${i}`, 2000, { fresh: 1 }));
    // Ships do not say what came out: they neither trigger it nor hide it.
    for (let i = 0; i < 300; i++) r.items.add(item(`S_${i}`, 2000));
    expect(findingsOf(r, emptyHistory())[0]).toMatchObject({ finding: 'repeat_work', count: 120, item_ms: 240_000 });
  });

  it('never sends more than the cap', () => {
    const r = step({ fresh: 0, durationMs: 3_600_000, power: power({ cpuShareOfLimitPct: 5 }) });
    for (let i = 0; i < 200; i++) r.items.add(item(`I_${i}`, i > 180 ? 900_000 : 100));
    for (const w of ['one', 'two', 'three', 'four', 'five', 'six', 'seven']) {
      r.logs.add({ type: 'warning', message: `kind ${w}` });
    }
    expect(findingsOf(r, emptyHistory()).length).toBeLessThanOrEqual(MAX_FINDINGS);
  });

  it('knows a new warning from one seen before', () => {
    const r = step();
    r.logs.add({ type: 'warning', message: 'AEGS_A: no mesh' });
    expect(findingsOf(r, emptyHistory())[0]).toMatchObject({ finding: 'warning', is_new: true, runs_seen: 1 });
    expect(findingsOf(r, remember(r, emptyHistory(), 1))[0]).toMatchObject({ is_new: false, runs_seen: 2 });
  });
});

describe('history', () => {
  it('starts over on an unreadable file', () => {
    for (const text of [null, '', '{', '[]', '{"v":2}', '{"v":1,"steps":[]}']) {
      expect(parseHistory(text)).toEqual(emptyHistory());
    }
    const h = remember(step(), emptyHistory(), 1);
    expect(parseHistory(JSON.stringify(h))).toEqual(h);
  });

  it('stays small', () => {
    let h = emptyHistory();
    for (let i = 0; i < 30; i++) h = remember(step(), h, i);
    expect(Object.values(h.steps)[0]).toHaveLength(10);
  });
});

it('builds the wire form', () => {
  const m = buildFindingMetric('extract', { finding: 'slow_step', item_ms: 5 }, { build_number: '1' });
  expect(m).toEqual({
    metric: FINDING_METRIC,
    value: 5,
    detail: { build_number: '1', phase: 'extract', finding: 'slow_step', item_ms: 5 },
  });
  expect(median([3, 1, 2, 10])).toBe(2.5);
});
