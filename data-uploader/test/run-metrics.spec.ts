import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  Stopwatch,
  buildPhaseMetric,
  buildRunMetric,
  cleanCounts,
  outcomeOf,
  sumCounts,
  topSubphases,
  PHASE_METRIC,
  RUN_METRIC,
  type RunEnv,
  type RunIdentity,
} from '../src/lib/run-metrics';
import { buildUsageBody, signUsageRequest, type TelemetryMeta } from '../src/lib/telemetry';

const id: RunIdentity = { gameChannel: 'LIVE', patchVersion: '5.0.0', buildNumber: '13468618' };
const env: RunEnv = {
  preset: 'balanced',
  cpuPct: 60,
  ramBudgetMb: 8192,
  gpuPct: 50,
  cores: 16,
  totalRamMb: 32 * 1024 + 100,
  disk: 'nvme',
  autoRun: false,
};

function clock(start = 1000) {
  let t = start;
  return { now: () => t, tick: (ms: number) => (t += ms) };
}

describe('Stopwatch', () => {
  it('leaves pauses out of the active time', () => {
    const c = clock();
    const w = new Stopwatch(c.now);
    c.tick(1000);
    w.pause();
    c.tick(5000);
    w.resume();
    c.tick(500);
    expect(w.activeMs()).toBe(1500);
    expect(w.pausedMs()).toBe(5000);
  });

  it('counts a pause that is still open', () => {
    const c = clock();
    const w = new Stopwatch(c.now);
    c.tick(100);
    w.pause();
    c.tick(300);
    expect(w.pausedMs()).toBe(300);
    expect(w.activeMs()).toBe(100);
  });

  it('splits the time into sub-steps and adds up a sub-step met twice', () => {
    const c = clock();
    const w = new Stopwatch(c.now);
    w.mark('discover');
    c.tick(200);
    w.mark('discover'); // same step again: no split
    c.tick(100);
    w.mark('datacore');
    c.tick(1000);
    w.mark('discover');
    c.tick(50);
    expect(w.subphases()).toEqual({ discover: 350, datacore: 1000 });
  });

  it('does not book a pause onto the running sub-step', () => {
    const c = clock();
    const w = new Stopwatch(c.now);
    w.mark('codex_ships');
    c.tick(100);
    w.pause();
    c.tick(10_000);
    w.resume();
    c.tick(100);
    expect(w.subphases()).toEqual({ codex_ships: 200 });
  });
});

describe('buildPhaseMetric', () => {
  it('carries step, duration, game build, preset and machine profile', () => {
    const m = buildPhaseMetric(
      { phase: 'catalog', outcome: 'ok', durationMs: 61_234.6, counts: { items: 4200, sent: 10 } },
      id,
      env,
    );
    expect(m.metric).toBe(PHASE_METRIC);
    expect(m.value).toBe(61_235);
    expect(m.detail).toMatchObject({
      phase: 'catalog',
      outcome: 'ok',
      duration_ms: 61_235,
      paused_ms: 0,
      game_channel: 'LIVE',
      patch_version: '5.0.0',
      build_number: '13468618',
      perf_preset: 'balanced',
      gpu: true,
      cores: 16,
      ram_gb: 32,
      disk: 'nvme',
      auto_run: false,
      items: 4200,
      sent: 10,
    });
  });

  it('names a custom performance mix and keeps an error code short', () => {
    const m = buildPhaseMetric(
      { phase: 'bundle', outcome: 'error', durationMs: 5, errorCode: 'x'.repeat(100) },
      id,
      { ...env, preset: null, gpuPct: 0 },
    );
    expect(m.detail?.perf_preset).toBe('custom');
    expect(m.detail?.gpu).toBe(false);
    expect(String(m.detail?.error_code).length).toBe(40);
  });

  it('stays below the server detail cap with many sub-steps', () => {
    const subs = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`codex_table_${i}`, i * 1000]));
    const m = buildPhaseMetric({ phase: 'catalog', outcome: 'ok', durationMs: 1, subphases: subs }, id, env);
    expect(Object.keys(m.detail?.subphases as object)).toHaveLength(30);
    expect(new TextEncoder().encode(JSON.stringify(m.detail)).length).toBeLessThan(4096);
  });
});

describe('buildRunMetric', () => {
  it('flattens the step times into one column each', () => {
    const m = buildRunMetric(
      {
        kind: 'upload',
        outcome: 'ok',
        durationMs: 9000,
        pausedMs: 1000,
        resumed: true,
        phases: { bundle: 1000, catalog: 8000 },
        counts: { catalog_items: 4200 },
      },
      id,
      env,
    );
    expect(m.metric).toBe(RUN_METRIC);
    expect(m.detail).toMatchObject({
      kind: 'upload',
      duration_ms: 9000,
      paused_ms: 1000,
      resumed: true,
      bundle_ms: 1000,
      catalog_ms: 8000,
      phase_count: 2,
      catalog_items: 4200,
      patch_version: '5.0.0',
    });
  });
});

describe('cleanCounts', () => {
  it('drops odd keys, non-scalars and non-finite numbers, and cuts strings', () => {
    expect(
      cleanCounts({
        items: 3,
        'Bad Key': 1,
        nan: Number.NaN,
        flag: true,
        empty: '',
        gate: 'r2_closed_' + 'x'.repeat(100),
        missing: null,
      }),
    ).toEqual({ items: 3, flag: true, gate: ('r2_closed_' + 'x'.repeat(100)).slice(0, 40) });
  });
});

describe('helpers', () => {
  it('sumCounts adds the numbers and says null for nothing', () => {
    expect(sumCounts({ ships: 3, items: 4 })).toBe(7);
    expect(sumCounts({})).toBeNull();
    expect(sumCounts(undefined)).toBeNull();
  });

  it('outcomeOf tells a pause and a cancel from a failure', () => {
    expect(outcomeOf({ ok: true })).toBe('ok');
    expect(outcomeOf({ ok: false, error: 'paused' })).toBe('paused');
    expect(outcomeOf({ ok: false, error: 'cancelled' }, 'paused')).toBe('paused');
    expect(outcomeOf({ ok: false, error: 'cancelled' }, 'running')).toBe('cancelled');
    expect(outcomeOf({ ok: false, error: 'boom' }, 'running')).toBe('error');
  });

  it('topSubphases ignores names that could carry a path', () => {
    expect(topSubphases({ 'C:\\Games\\x': 5, ok_step: 2 })).toEqual({ ok_step: 2 });
    expect(topSubphases({})).toBeNull();
  });
});

describe('usage wire', () => {
  const meta: TelemetryMeta = {
    appVersion: '0.9.0',
    buildId: 'abcd1234',
    channel: 'stable',
    os: 'win',
    osRelease: '10.0',
    arch: 'x64',
    installId: 'install',
    sessionId: 'session',
  };

  it('sends a usage batch for the data uploader', () => {
    const body = JSON.parse(buildUsageBody(meta, [{ metric: 'uploader_phase', value: 12, detail: { phase: 'extract' } }]));
    expect(body.type).toBe('usage');
    expect(body.product).toBe('data-uploader');
    expect(body.events).toEqual([{ metric: 'uploader_phase', value: 12, detail: { phase: 'extract' } }]);
  });

  it('signs it like a crash batch', () => {
    const hmac = (k: string, m: string) => createHmac('sha256', k).update(m).digest('hex');
    const req = signUsageRequest('https://x.supabase.co/', 'key', '0.9.0', hmac, 42, meta, [
      { metric: 'uploader_run', value: Number.NaN },
    ]);
    expect(req.url).toBe('https://x.supabase.co/functions/v1/ingest-telemetry');
    expect(req.headers['x-scc-signature']).toBe(hmac('key', `42.${req.body}`));
    expect(JSON.parse(req.body).events[0].value).toBeNull();
  });
});
