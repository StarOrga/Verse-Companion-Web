import { beforeEach, describe, expect, it, vi } from 'vitest';
import de from '../src/i18n/de.json';
import { applyLedger, shouldQuitAfterAutoRun, type AutoRunDecision } from '../src/lib/auto-run.js';
import type { DiscoveredChannel } from '../src/lib/discovery.js';
import { RetryLimit, withoutGaveUp } from '../src/lib/retry-limit.js';
import { planSubthemes, SUBTHEME_KEYS, type SubthemePlan } from '../src/lib/subthemes.js';
import { currentRun, gaveUpText, leftOutPart, noteIncomplete, setLost } from '../src/lib/retry-notice.js';
import { shortNames } from '../src/lib/short-names.js';

vi.mock('../src/lib/i18n.js', () => ({
  t: (key: string, params: Record<string, unknown> = {}) => {
    const text = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], de) as string;
    return text.replace(/\{\{(\w+)\}\}/g, (_m, p: string) => String(params[p]));
  },
}));

const KEY = { channel: 'LIVE', patchVersion: '4.10.3', buildNumber: '100' };
const AUTO = { automatic: true, failed: ['DRAK_Cutlass'] };
const MANUAL = { automatic: false, failed: ['DRAK_Cutlass'] };

let file: string | null;
const io = { read: () => file, write: (text: string) => void (file = text) };
/** A new app start: nothing but the file is left. */
const start = (version = '1.0.0') => new RetryLimit(io, version);

beforeEach(() => {
  file = null;
});

const giveUp = () => [1, 2, 3].map(() => start().note(KEY, 'hulls', AUTO));

describe('RetryLimit', () => {
  it('gives a part up after the third automatic attempt, across app starts', () => {
    expect(giveUp()).toEqual([false, false, true]);
    expect(start().gaveUp(KEY)).toEqual([{ part: 'hulls', failed: ['DRAK_Cutlass'] }]);
  });

  it('counts no manual run, but remembers what failed in it', () => {
    for (let i = 0; i < 5; i++) expect(start().note(KEY, 'hulls', MANUAL)).toBe(false);
    giveUp();
    // Given up already: a manual run that fails too does not hold the extract either.
    expect(start().note(KEY, 'hulls', { automatic: false, failed: ['AEGS_Idris'] })).toBe(true);
    expect(start().gaveUp(KEY)).toEqual([{ part: 'hulls', failed: ['AEGS_Idris'] }]);
  });

  it('starts at zero for another build, another uploader version and a part that landed', () => {
    giveUp();
    expect(start().gaveUp({ ...KEY, buildNumber: '101' })).toEqual([]);
    expect(start('1.0.1').gaveUp(KEY)).toEqual([]);
    start().clear(KEY, ['silhouettes']);
    expect(start().gaveUp(KEY)).toHaveLength(1);
    start().clear(KEY, ['hulls']);
    expect(start().gaveUp(KEY)).toEqual([]);
  });

  it('never gives up on a build it cannot tell apart, and survives a damaged file', () => {
    const unknown = { ...KEY, buildNumber: '' };
    for (let i = 0; i < 5; i++) expect(start().note(unknown, 'hulls', AUTO)).toBe(false);
    file = '{"half';
    expect(start().gaveUp(KEY)).toEqual([]);
    expect(start().note(KEY, 'hulls', AUTO)).toBe(false);
  });
});

describe('an automatic run after the limit', () => {
  const channel = { channel: 'LIVE', installPath: 'C:/LIVE', version: '4.10.3', buildNumber: '100' } as DiscoveredChannel;
  const same: AutoRunDecision = { run: false, reason: 'already-uploaded' };
  const open = (...pending: SubthemePlan['pending']): SubthemePlan => ({
    skip: SUBTHEME_KEYS.filter((k) => !pending.includes(k)),
    pending,
    reason: 'ledger',
  });
  const decide = (plan: SubthemePlan) =>
    applyLedger(same, [{ channel, plan: withoutGaveUp(plan, start().gaveUp(KEY)) }]);

  it('does not start for the hulls alone, says why, and keeps the app open', () => {
    expect(decide(open('hulls')).run).toBe(true);
    giveUp();
    const d = decide(open('hulls'));
    expect(d).toEqual({ run: false, reason: 'gave-up', gaveUp: [{ part: 'hulls', failed: ['DRAK_Cutlass'] }] });
    expect(shouldQuitAfterAutoRun({ startedHidden: true, afterAutoRun: 'quit', reason: d.reason })).toBe(false);
  });

  it('still does the other open parts', () => {
    giveUp();
    expect(decide(open('silhouettes', 'hulls'))).toMatchObject({ run: true, pending: ['silhouettes'] });
  });

  it('leaves a forced run complete', () => {
    giveUp();
    const forced = planSubthemes({ buildNumber: '100', ledger: [], force: true });
    expect(withoutGaveUp(forced, start().gaveUp(KEY)).pending).toContain('hulls');
  });
});

describe('the warning', () => {
  it('names the part and what failed, and shortens a long list', () => {
    const text = gaveUpText([{ part: 'hulls', failed: ['DRAK_Cutlass', 'AEGS_Idris'] }]);
    expect(text).toContain('3D-Hüllen (DRAK_Cutlass, AEGS_Idris)');
    expect(shortNames(Array.from({ length: 10 }, (_, i) => `S${i}`))).toBe('S0, S1, S2, S3, S4, S5, S6, S7 +2');
    expect(gaveUpText([])).toBe('');
  });

  it('marks the tile of a part that was given up as missing, not as unchanged', () => {
    expect(leftOutPart('hulls', undefined)).toEqual({ kind: 'skipped' });
    expect(leftOutPart('hulls', [{ part: 'hulls', failed: ['X'] }])).toMatchObject({ kind: 'missing' });
  });

  it('comes with the attempt that reaches the limit', async () => {
    const count: Parameters<typeof noteIncomplete>[1] = async (part, run) => start().note(KEY, part, run);
    setLost('hulls', ['DRAK_Cutlass']);
    currentRun.automatic = true;
    expect(await noteIncomplete('hulls', count)).toBe('');
    expect(await noteIncomplete('hulls', count)).toBe('');
    expect(await noteIncomplete('hulls', count)).toContain('DRAK_Cutlass');
  });
});
