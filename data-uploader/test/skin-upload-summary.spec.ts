import { describe, it, expect } from 'vitest';
import {
  packagesNotBuilt,
  shipsToUpload,
  skinsOutcome,
  tallySkinUpload,
  skinUploadFrame,
  skinUploadStatus,
  skinUploadComplete,
  type SkinUploadTallyInput,
} from '../src/lib/skin-upload-summary.js';
import { load as loadI18n, t } from '../src/lib/i18n.js';

const fresh = (n: number): SkinUploadTallyInput[] => Array.from({ length: n }, () => ({ ok: true }));
const cached = (n: number): SkinUploadTallyInput[] =>
  Array.from({ length: n }, () => ({ ok: true, cached: true }));
const empty = (n: number): SkinUploadTallyInput[] =>
  Array.from({ length: n }, () => ({ ok: true, empty: true }));
const failed = (n: number): SkinUploadTallyInput[] => Array.from({ length: n }, () => ({ ok: false }));

/** Echoes key + params so the composition is asserted independent of a dictionary. */
const echo = (key: string, params: Record<string, string | number> = {}): string =>
  `${key}${Object.keys(params).length ? JSON.stringify(params) : ''}`;

describe('tallySkinUpload', () => {
  it('buckets every ship exactly once', () => {
    const tally = tallySkinUpload([...fresh(3), ...cached(2), ...empty(4), ...failed(1)]);
    expect(tally).toEqual({
      total: 10,
      attempted: 6,
      live: 5,
      fresh: 3,
      cached: 2,
      empty: 4,
      failed: 1,
      pct: 83,
      gate: null,
      notAttempted: 0,
      packagesFailed: 0,
      blueprintsFailed: 0,
      notBuilt: 0,
      refused: [],
      damaged: [],
      waiting: ['?'],
      noStorage: false,
      withheld: [],
    });
  });

  it('a failed ship is never counted as cached or empty, whatever else it carries', () => {
    const tally = tallySkinUpload([{ ok: false, cached: true, empty: true }]);
    expect(tally.failed).toBe(1);
    expect(tally.empty).toBe(0);
    expect(tally.cached).toBe(0);
    expect(tally.attempted).toBe(1);
  });

  it('an empty run is 100 % of nothing, not NaN', () => {
    expect(tallySkinUpload([]).pct).toBe(100);
    expect(tallySkinUpload(empty(5)).pct).toBe(100);
  });

  it('the fraction and the percentage always describe the same numbers', () => {
    for (const results of [
      [...fresh(251), ...empty(25)],
      [...fresh(251), ...failed(25)],
      [...fresh(200), ...cached(51), ...empty(20), ...failed(5)],
      [...failed(3)],
    ]) {
      const tally = tallySkinUpload(results);
      expect(tally.pct).toBe(Math.floor((tally.live / tally.attempted) * 100));
      expect(tally.live + tally.failed).toBe(tally.attempted);
      expect(tally.attempted + tally.empty).toBe(tally.total);
    }
  });
});

describe('the 251 / 276 run (admin feedback 59853b44)', () => {
  it('25 ships without a 3D model: 251 / 251 (100 %), and the 25 are named as skipped', () => {
    const tally = tallySkinUpload([...fresh(240), ...cached(11), ...empty(25)]);
    const frame = skinUploadFrame(tally, echo);
    expect(frame.current).toBe(251);
    expect(frame.total).toBe(251);
    expect(frame.overallPct).toBe(100);
    expect(frame.phaseLabel).toBe('skins.stepUploadDone');
    expect(frame.detail).toBe('skins.skippedNoModel{"n":25}');
  });

  it('25 ships failed: 251 / 276 (90 %), the head says so, and the status line is a warning', () => {
    const tally = tallySkinUpload([...fresh(251), ...failed(25)]);
    const frame = skinUploadFrame(tally, echo);
    expect(frame.current).toBe(251);
    expect(frame.total).toBe(276);
    expect(frame.overallPct).toBe(90);
    expect(frame.phaseLabel).toBe('skins.stepUploadDonePartial{"n":25}');
    expect(frame.detail).toBe('skins.failedCount{"n":25}');
    const status = skinUploadStatus(tally, echo);
    expect(status.level).toBe('warn');
    expect(status.message).toBe('skins.partialStatus{"live":251,"attempted":276,"failed":25}');
  });

  it('never again "251 / 276 (100 %)": a full bar implies nothing was lost', () => {
    const tally = tallySkinUpload([...fresh(251), ...empty(20), ...failed(5)]);
    const frame = skinUploadFrame(tally, echo);
    expect(frame.overallPct).toBe(98);
    expect(frame.current).toBe(251);
    expect(frame.total).toBe(256);
    expect(frame.detail).toBe('skins.skippedNoModel{"n":20} · skins.failedCount{"n":5}');
  });
});

describe('skinUploadStatus', () => {
  it('a clean run keeps the plain "done" line', () => {
    const status = skinUploadStatus(tallySkinUpload([...fresh(4), ...cached(1)]), echo);
    expect(status).toEqual({ level: 'ok', message: 'skins.done{"n":5}' });
  });

  it('skipped ships are appended even on an otherwise clean run', () => {
    const status = skinUploadStatus(tallySkinUpload([...fresh(4), ...empty(2)]), echo);
    expect(status).toEqual({ level: 'ok', message: 'skins.done{"n":4} · skins.noModels{"n":2}' });
  });
});

describe('with the shipped dictionaries', () => {
  it('renders the German card frame and status for a run with skips and failures', async () => {
    await loadI18n('de');
    const tally = tallySkinUpload([...fresh(251), ...empty(20), ...failed(5)]);
    const frame = skinUploadFrame(tally, t);
    expect(frame.phaseLabel).toBe('3D-Modelle hochgeladen — 5 fehlgeschlagen');
    expect(frame.detail).toBe('20 übersprungen (kein 3D-Modell) · 5 fehlgeschlagen');
    expect(skinUploadStatus(tally, t).message).toBe(
      '251 / 256 Schiffe hochgeladen — 5 fehlgeschlagen (siehe Protokoll) · 20 Schiff(e) ohne baubares 3D-Modell',
    );
  });

  it('renders the English equivalent', async () => {
    await loadI18n('en');
    const tally = tallySkinUpload([...fresh(251), ...empty(25)]);
    const frame = skinUploadFrame(tally, t);
    expect(frame.phaseLabel).toBe('3D models uploaded');
    expect(frame.detail).toBe('25 skipped (no 3D model)');
    expect(skinUploadStatus(tally, t)).toEqual({
      level: 'ok',
      message: '3D models done — 251 ship(s) live. · 25 ship(s) without a buildable 3D model',
    });
  });
});

describe('R2 cost gate', () => {
  const stopped: SkinUploadTallyInput[] = [...fresh(2), { ok: false, gate: 'r2_usage_unknown' }];

  it('tallies the gate and the ships the run never reached', () => {
    const tally = tallySkinUpload(stopped, 4);
    expect(tally.gate).toBe('r2_usage_unknown');
    expect(tally.notAttempted).toBe(1);
    expect(tallySkinUpload(fresh(3)).notAttempted).toBe(0);
    expect(tallySkinUpload(fresh(3)).gate).toBeNull();
  });

  it('names the gate in one German sentence', async () => {
    await loadI18n('de');
    const status = skinUploadStatus(tallySkinUpload(stopped, 4), t);
    expect(status.level).toBe('warn');
    expect(status.message).toContain('R2-Kostenbremse');
    expect(status.message).toContain('1 Schiff(e) nicht versucht');
    expect(skinUploadFrame(tallySkinUpload(stopped, 4), t).detail).toContain('1 Schiff(e) nicht versucht');
  });

  it('names the gate in one English sentence', async () => {
    await loadI18n('en');
    const status = skinUploadStatus(tallySkinUpload(stopped, 4), t);
    expect(status.level).toBe('warn');
    expect(status.message).toContain('R2 cost gate');
    expect(status.message).toContain('1 ship(s) not attempted');
  });

  it('resolves every gate key in both shipped dictionaries', async () => {
    for (const loc of ['en', 'de'] as const) {
      await loadI18n(loc);
      for (const gate of ['r2_usage_unknown', 'r2_free_tier_guard', 'storage_quota_exceeded'] as const) {
        const { message } = skinUploadStatus(tallySkinUpload([{ ok: false, gate }], 3), t);
        expect(message, `${loc}/${gate}`).not.toContain('skins.gate.');
      }
    }
  });
});


describe('ships the upload never reached', () => {
  it('are a warning and never "complete", with or without a gate', () => {
    // A pause used to answer with an empty result list for 300 ships: nothing
    // failed, so the hulls were recorded as uploaded.
    const tally = tallySkinUpload([], 300);
    expect(skinUploadComplete(tally)).toBe(false);
    expect(skinUploadStatus(tally, echo)).toEqual({
      level: 'warn',
      message: 'skins.done{"n":0} · skins.gate.notAttempted{"n":300}',
    });
  });

  it('a run that sent everything is complete', () => {
    expect(skinUploadComplete(tallySkinUpload([...fresh(2), ...empty(1)], 3))).toBe(true);
    expect(skinUploadComplete(tallySkinUpload([...fresh(2), ...failed(1)], 3))).toBe(false);
  });
});

describe('3D packages and drawings that did not land', () => {
  const lost: SkinUploadTallyInput[] = [
    { ok: true, package: { ok: false }, blueprint: { ok: true } },
    { ok: true, cached: true, package: { ok: true }, blueprint: { ok: false } },
  ];

  it('are counted and keep the run from being complete, although every ship is live', () => {
    const tally = tallySkinUpload(lost, 2, [{ kind: 'armor', total: 10, live: 7 }]);
    expect(tally).toMatchObject({ live: 2, failed: 0, packagesFailed: 4, blueprintsFailed: 1 });
    expect(skinUploadComplete(tally)).toBe(false);
    expect(skinUploadStatus(tally, echo)).toEqual({
      level: 'warn',
      message: 'skins.done{"n":2} · skins.packagesFailed{"n":4} · skins.drawingsFailed{"n":1}',
    });
    expect(skinUploadFrame(tally, echo).detail).toBe('skins.packagesFailed{"n":4} · skins.drawingsFailed{"n":1}');
  });

  it('a gate that closed on a package or a drawing is named like one on a ship', () => {
    const gate = 'r2_free_tier_guard' as const;
    expect(tallySkinUpload([{ ok: true, package: { ok: false, gate } }]).gate).toBe(gate);
    expect(tallySkinUpload([{ ok: true, blueprint: { ok: false, gate } }]).gate).toBe(gate);
    expect(tallySkinUpload(fresh(1), 1, [{ kind: 'item', total: 3, live: 1, gate }]).gate).toBe(gate);
  });

  it('are named in both shipped dictionaries', async () => {
    for (const loc of ['en', 'de'] as const) {
      await loadI18n(loc);
      const { message } = skinUploadStatus(tallySkinUpload(lost, 2), t);
      expect(message, loc).not.toContain('skins.');
    }
  });
});

describe('ships the 3D build lost', () => {
  it('are not sent, although their folder with the icons is there', () => {
    const ships = [{ ship_id: 'FINE' }, { ship_id: 'TIMED_OUT' }];
    expect(shipsToUpload(ships, [{ ship_id: 'TIMED_OUT' }, { ship_id: 'NEVER_BUILT' }])).toEqual([{ ship_id: 'FINE' }]);
    expect(shipsToUpload(ships, undefined)).toEqual(ships);
  });

  it('keep a run open whose every built ship is live', async () => {
    const tally = tallySkinUpload(fresh(3), 3, [], 2);
    expect(tally).toMatchObject({ live: 3, failed: 0, notBuilt: 2 });
    expect(skinUploadComplete(tally)).toBe(false);
    for (const loc of ['en', 'de'] as const) {
      await loadI18n(loc);
      const { level, message } = skinUploadStatus(tally, t);
      expect(level).toBe('warn');
      expect(message, loc).toMatch(/2 (Schiff|ship)/);
    }
  });
});

describe('packages the 3D build lost', () => {
  it('keep the run open', () => {
    const tally = tallySkinUpload([{ ok: true }], 1, [packagesNotBuilt(['helmet_01'])]);
    expect(tally.packagesFailed).toBe(1);
    expect(skinUploadComplete(tally)).toBe(false);
  });
});

describe('which run uses up an attempt', () => {
  const lostPackage = [packagesNotBuilt(['helmet_01'])];

  it('one that could not build something', () => {
    expect(skinsOutcome(tallySkinUpload(fresh(2), 2, [], 1), 0)).toBe('warn');
    expect(skinsOutcome(tallySkinUpload(fresh(2), 2, lostPackage), 1)).toBe('warn');
  });

  it('not one the network, the server, the sign-in or the cost gate stopped', () => {
    const gate = 'r2_free_tier_guard' as const;
    for (const tally of [
      tallySkinUpload([...fresh(1), ...failed(1)], 2),
      tallySkinUpload([{ ok: true, package: { ok: false } }], 1),
      tallySkinUpload([{ ok: true, blueprint: { ok: false } }], 1),
      tallySkinUpload(fresh(1), 1, [{ kind: 'armor', total: 3, live: 2 }]),
      tallySkinUpload([{ ok: false, gate }], 5),
    ]) {
      expect(skinsOutcome(tally, 0)).toBe('held');
    }
    // Something not built as well: what was built still waits for the server.
    expect(skinsOutcome(tallySkinUpload(failed(1), 1, lostPackage, 1), 1)).toBe('held');
  });

  it('one that the server refused for good', () => {
    const ship = { ship_id: 'IDRIS', ok: false, refused: true as const };
    for (const tally of [
      tallySkinUpload([...fresh(1), ship], 2),
      tallySkinUpload([{ ship_id: 'IDRIS', ok: true, package: { ok: false, refused: true }, blueprint: { ok: false, refused: true } }], 1),
      tallySkinUpload(fresh(1), 1, [{ kind: 'armor', total: 3, live: 2, refused: ['IDRIS'] }]),
    ]) {
      expect(skinsOutcome(tally, 0)).toBe('warn');
      expect(skinUploadStatus(tally, echo).message).toContain('skins.refused{"names":"IDRIS"}');
    }
    // One 5xx next to it does not hide it, but in an outage everything waits for the server.
    expect(skinsOutcome(tallySkinUpload([ship, ...failed(1)], 2), 0)).toBe('warn');
    expect(skinsOutcome(tallySkinUpload([ship, ...failed(2)], 3), 0)).toBe('held');
    expect(skinsOutcome(tallySkinUpload([ship, { ok: false, gate: 'r2_free_tier_guard' }], 3), 0)).toBe('held');
  });

  it('one that found a package damaged on disk', () => {
    const tally = tallySkinUpload([{ ship_id: 'IDRIS', ok: true, package: { ok: false, damaged: true } }], 1, [
      { kind: 'item', total: 2, live: 1, damaged: ['gun'] },
    ]);
    expect(skinsOutcome(tally, 0)).toBe('warn');
    expect(skinUploadStatus(tally, echo).message).toContain('skins.damaged{"names":"IDRIS, gun"}');
  });

  it('one that failed on this PC, whatever part it was', () => {
    for (const r of [
      { ship_id: 'IDRIS', ok: false, damaged: true as const },
      { ship_id: 'IDRIS', ok: true, blueprint: { ok: false, damaged: true as const } },
    ]) {
      const tally = tallySkinUpload([...fresh(1), r], 2);
      expect(tally).toMatchObject({ damaged: ['IDRIS'], waiting: [] });
      expect(skinsOutcome(tally, 0)).toBe('warn');
    }
  });

  it('one against a server without storage for packages, with the reason once', () => {
    const tally = tallySkinUpload([{ ship_id: 'IDRIS', ok: true, package: { ok: false, refused: true, error: 'r2_required' } }], 1);
    expect(skinsOutcome(tally, 0)).toBe('warn');
    expect(skinUploadStatus(tally, echo).message).toContain('skins.noStorage');
  });

  it('nor one whose only gap is a model the tools cannot make, which it names', () => {
    const tally = tallySkinUpload(fresh(1), 1, [], 0, ['IDRIS', 'gun']);
    expect(skinsOutcome(tally, 0)).toBe('ok');
    expect(skinUploadStatus(tally, echo)).toMatchObject({ level: 'ok', message: expect.stringContaining('skins.withheld{"names":"IDRIS, gun"}') });
  });

  it('nor one that sent everything', () => {
    expect(skinsOutcome(tallySkinUpload([...fresh(2), ...empty(1)], 3), 0)).toBe('ok');
  });
});
