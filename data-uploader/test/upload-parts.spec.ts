import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { load as loadI18n } from '../src/lib/i18n.js';
import { RetryLimit } from '../src/lib/retry-limit.js';
import { currentRun } from '../src/lib/retry-notice.js';
import type { StepCalls, StepContext, StepView } from '../src/lib/run-steps.js';
import type { SkinUploadTallyInput, StandalonePackageTally } from '../src/lib/skin-upload-summary.js';
import type { SubthemeKey } from '../src/lib/subthemes.js';
import { runContinuation, runLocalParts, type PartsEnd } from '../src/lib/upload-parts.js';

/**
 * Whole runs of the outline and hull steps against a PC and a server that only
 * exist here: what the build and the upload answer is set per test, the attempt
 * counter is the real one.
 */

const EXTRACT = {
  channel: 'LIVE',
  patch_version: '4.10.3',
  build_number: '100',
  output_dir: 'C:/LIVE/.sc-companion-extracts/LIVE-4.10.3',
  tool_version: '1.0.0',
};
const KEY = { channel: 'LIVE', patchVersion: '4.10.3', buildNumber: '100' };
const SHIPS = ['AURORA', 'IDRIS'];

type HullBuild = Awaited<ReturnType<StepCalls['skin']['start']>>;

class World {
  extract: 'there' | 'kept' | 'gone' = 'there';
  job: { status: string; silhouettes?: { status: string; skipped?: true } } | null = { status: 'running' };
  recorded: SubthemeKey[] = [];
  /** Every list of ships handed to the upload. */
  sent: string[][] = [];
  cleaned: object[] = [];
  steps: string[] = [];
  stages: Record<string, string> = {};
  log: string[] = [];
  status = '';
  attempts: string | null = null;

  tools = { ok: true } as { ok: boolean; error?: string };
  outlines: () => { ok: boolean; result?: { failed: string[] }; error?: string } = () => ({ ok: true, result: { failed: [] } });
  outlineUpload = async (): Promise<{ ok: boolean; error?: string }> => ({ ok: true });
  hulls: () => HullBuild = () => ({ ok: true });
  uploadShip: (id: string) => Partial<SkinUploadTallyInput> = () => ({});
  /** What the upload found besides ships. */
  packages: () => StandalonePackageTally[] = () => [];
  duringUpload: () => 'paused' | null = () => null;

  private context(): StepContext {
    const off = (): void => {};
    // A new app start each time: only the file with the attempts is left.
    const limit = new RetryLimit({ read: () => this.attempts, write: (x) => void (this.attempts = x) }, '1.0.0');
    const sc: StepCalls = {
      uploadJob: {
        get: async () => ({
          signal: this.job?.status === 'paused' ? 'paused' : 'running',
          resumable: this.job !== null,
          state: this.job,
        }),
        finish: async () => void (this.job = null),
      },
      subthemes: {
        record: async (_key, parts) => {
          this.recorded.push(...parts);
          limit.clear(KEY, parts);
        },
        incomplete: async (key, part, run) => limit.note(key, part, run),
      },
      cleanup: {
        extractDir: async (dir, info) => {
          expect(dir).toBe(EXTRACT.output_dir);
          this.extract = 'gone';
          this.cleaned.push(info);
          return { ok: true };
        },
        keepForContinuation: async () => void (this.extract = 'kept'),
      },
      catalog: {
        currentBuild: async () => 'build-1',
        silhouettes: async (_token, _dir, _build, complete) => {
          const res = await this.outlineUpload();
          if (res.ok && complete !== false && this.job) this.job.silhouettes = { status: 'done' };
          return res;
        },
        silhouettesSkipped: async () => void (this.job && (this.job.silhouettes = { status: 'done', skipped: true })),
        onEvent: () => off,
      },
      skin: {
        ensureTools: async () => this.tools,
        onToolProgress: () => off,
        start: async () => ({
          ships: SHIPS.map((id) => ({ ship_id: id, export_dir: `C:/skins/${id}` })),
          failedShips: [],
          failedPackages: [],
          ...this.hulls(),
        }),
        upload: async (_token, ships, exportRoot) => {
          expect(exportRoot).toBe('C:/LIVE/.sc-companion-extracts/skins-4.10.3');
          this.sent.push(ships.map((s) => s.shipId));
          const interrupted = this.duringUpload();
          if (interrupted) return { interrupted };
          return { interrupted: null, results: ships.map((s) => ({ ok: true, ship_id: s.shipId, ...this.uploadShip(s.shipId) })), packages: this.packages() };
        },
        onEvent: () => off,
      },
      silhouette: { start: async () => this.outlines(), onEvent: () => off },
    };
    const view: StepView = {
      progress: { update: off, stop: off },
      goStep: (step) => void this.steps.push(step),
      setStage: (key, state) => void (this.stages[key] = state),
      setStageMeta: off,
      startStage: (key) => void (this.stages[key] = 'active'),
      tipStage: off,
      activeStage: () => null,
      setAuthStatus: (msg) => void (this.status = msg),
      log: (line) => void this.log.push(line),
      notePart: off,
      setOpenParts: off,
    };
    return {
      sc,
      view,
      state: { authToken: 'jwt', subthemePlan: null, continuation: null, skinUploadStatus: null },
      installFor: () => ({ installPath: 'C:/LIVE', dataP4kPath: 'C:/LIVE/Data.p4k' }),
    };
  }

  /** The first run of a build, after its Codex step. */
  full(skipped: SubthemeKey[] = []): Promise<PartsEnd> {
    this.job ??= { status: 'running' };
    return runLocalParts(this.context(), { result: EXTRACT, ledgerKey: KEY, skipped: new Set(skipped), bundleId: 'b1' });
  }

  /** The next start: only what is still open, from the extract that was kept. */
  next(): Promise<PartsEnd> {
    this.job ??= { status: 'running' };
    const open = (['silhouettes', 'hulls'] as const).filter((p) => !this.recorded.includes(p));
    return runContinuation(this.context(), EXTRACT, KEY, { extract: 'reuse', steps: open });
  }
}

let pc: World;
beforeAll(() => loadI18n('de'));
beforeEach(() => {
  pc = new World();
  currentRun.automatic = true;
});

describe('a run in which everything works', () => {
  it('records both parts and removes the extract', async () => {
    expect(await pc.full()).toBe('done');
    expect(pc.steps).toEqual(['silhouettes', 'models']);
    expect(pc.recorded).toEqual(['silhouettes', 'hulls']);
    expect(pc.sent).toEqual([SHIPS]);
    expect(pc.job).toBeNull();
    expect(pc.extract).toBe('gone');
    expect(pc.cleaned).toEqual([{ bundleId: 'b1', channel: 'LIVE', version: '4.10.3' }]);
  });

  it('builds nothing for parts the plan leaves out', async () => {
    pc.outlines = pc.hulls = () => {
      throw new Error('must not build');
    };
    expect(await pc.full(['silhouettes', 'hulls'])).toBe('done');
    expect(pc.recorded).toEqual([]);
    expect(pc.stages).toMatchObject({ silBuild: 'skipped', skinsUpload: 'skipped' });
    expect(pc.extract).toBe('gone');
  });

  it('notes ships without hardpoint anchors and settles the outlines all the same', async () => {
    pc.outlines = () => ({ ok: true, result: { failed: [], ships: 2, shipsWithoutAnchors: 1 } });
    await pc.full();
    expect(pc.log.some((l) => l.includes('Hardpoint-Anker'))).toBe(true);
    expect(pc.recorded).toContain('silhouettes');
    expect(pc.extract).toBe('gone');
  });
});

describe('a hull that ran out of time', () => {
  const timedOut = { ok: true, failedShips: [{ ship_id: 'IDRIS', reason: 'timed out' }] };

  it('is not sent, keeps the extract, and lands on the next start', async () => {
    pc.hulls = () => timedOut;
    await pc.full();
    expect(pc.sent).toEqual([['AURORA']]);
    expect(pc.recorded).toEqual(['silhouettes']);
    expect(pc.extract).toBe('kept');

    pc.hulls = () => ({ ok: true });
    await pc.next();
    expect(pc.steps).toEqual(['silhouettes', 'models', 'models']);
    expect(pc.sent.at(-1)).toEqual(SHIPS);
    expect(pc.recorded).toEqual(['silhouettes', 'hulls']);
    expect(pc.extract).toBe('gone');
  });

  it('does not keep the packages of the same build from being sent, even when no ship is left', async () => {
    pc.hulls = () => ({ ok: true, failedShips: SHIPS.map((ship_id) => ({ ship_id, reason: 'timed out' })) });
    await pc.full();
    expect(pc.sent).toEqual([[]]);
    expect(pc.extract).toBe('kept');
  });

  it('is given up after the third automatic run: named, never sent, extract removed', async () => {
    pc.hulls = () => timedOut;
    await pc.full();
    await pc.next();
    expect(pc.extract).toBe('kept');
    await pc.next();
    expect(pc.extract).toBe('gone');
    expect(pc.status).toContain('IDRIS');
    expect(pc.recorded).toEqual(['silhouettes']);
    expect(pc.sent.flat()).not.toContain('IDRIS');
  });

  it('is never given up by runs the operator starts', async () => {
    currentRun.automatic = false;
    pc.hulls = () => timedOut;
    await pc.full();
    for (let i = 0; i < 4; i++) await pc.next();
    expect(pc.extract).toBe('kept');
  });
});

describe('a hull the tools cannot make', () => {
  it('is named and costs neither an attempt nor the extract', async () => {
    pc.hulls = () => ({ ok: true, withheld: ['IDRIS'] });
    await pc.full();
    expect(pc.recorded).toEqual(['silhouettes', 'hulls']);
    expect(pc.extract).toBe('gone');
    expect(pc.attempts).toBeNull();
    expect(pc.log.some((l) => l.includes('nicht baubar') && l.includes('IDRIS'))).toBe(true);
  });
});

describe('outlines that could not be built', () => {
  it('keep the extract although every hull landed, until they are given up', async () => {
    pc.outlines = () => ({ ok: true, result: { failed: ['BIG'] } });
    await pc.full();
    expect(pc.recorded).toEqual(['hulls']);
    expect(pc.extract).toBe('kept');
    await pc.next();
    expect(pc.extract).toBe('kept');
    await pc.next();
    expect(pc.steps.slice(2)).toEqual(['silhouettes', 'silhouettes']);
    expect(pc.extract).toBe('gone');
    expect(pc.status).toContain('BIG');
  });
});

describe('an outage', () => {
  const outages: Record<string, (w: World) => void> = {
    'the converter download fails': (w) => void (w.tools = { ok: false, error: 'offline' }),
    'the server answers 5xx': (w) => {
      w.outlineUpload = async () => ({ ok: false, error: 'HTTP 503' });
      w.uploadShip = () => ({ ok: false });
    },
    'the calls themselves throw': (w) => {
      w.outlineUpload = async () => {
        throw new Error('fetch failed');
      };
      w.duringUpload = () => {
        throw new Error('fetch failed');
      };
    },
    'the cost gate closes after the first ship': (w) => {
      w.outlineUpload = async () => ({ ok: false, error: 'HTTP 503' });
      w.uploadShip = (id) => (id === 'IDRIS' ? { ok: false, gate: 'r2_free_tier_guard' } : {});
    },
  };

  it.each(Object.keys(outages))('never counts, however often it happens: %s', async (name) => {
    outages[name]!(pc);
    await pc.full();
    for (let i = 0; i < 5; i++) await pc.next();
    expect(pc.attempts).toBeNull();
    expect(pc.recorded).toEqual([]);
    expect(pc.extract).toBe('kept');

    const well = new World();
    Object.assign(pc, { tools: well.tools, outlineUpload: well.outlineUpload, uploadShip: well.uploadShip, duringUpload: well.duringUpload });
    await pc.next();
    expect(pc.recorded).toEqual(['silhouettes', 'hulls']);
    expect(pc.extract).toBe('gone');
  });
});

describe('an upload the server refuses for good', () => {
  it('ends after the third automatic run and is named', async () => {
    pc.outlineUpload = async () => ({ ok: false, error: 'silhouettes → HTTP 400 invalid_body', refused: true });
    pc.uploadShip = (id) => (id === 'IDRIS' ? { ok: false, refused: true } : {});
    await pc.full();
    expect(pc.status).toContain('endgültig abgelehnt: IDRIS');
    expect(pc.extract).toBe('kept');
    await pc.next();
    expect(pc.extract).toBe('kept');
    await pc.next();
    expect(pc.extract).toBe('gone');
    expect(pc.status).toContain('IDRIS');
    expect(pc.status).toContain('HTTP 400 invalid_body');
    expect(pc.recorded).toEqual([]);
  });

  it('counts next to a hull that could not be built, but not next to an outage', async () => {
    pc.hulls = () => ({ ok: true, failedShips: [{ ship_id: 'AURORA', reason: 'timed out' }] });
    pc.uploadShip = () => ({ ok: false, refused: true });
    await pc.full(['silhouettes']);
    expect(JSON.parse(pc.attempts!)).toMatchObject([{ attempts: 1, failed: ['AURORA', 'IDRIS'] }]);
    pc.hulls = () => ({ ok: true });
    pc.uploadShip = (id) => (id === 'IDRIS' ? { ok: false, refused: true } : { ok: false, blueprint: { ok: false } });
    await pc.next();
    expect(JSON.parse(pc.attempts!)).toMatchObject([{ attempts: 1 }]);
  });

  it('counts although one more ship met a 5xx, and the last warning names both', async () => {
    pc.uploadShip = (id) => (id === 'IDRIS' ? { ok: false, refused: true } : { ok: false });
    await pc.full();
    await pc.next();
    await pc.next();
    expect(pc.extract).toBe('gone');
    expect(pc.status).toContain('IDRIS, AURORA');
  });

  it('ends against a server without storage for packages, and says that', async () => {
    pc.uploadShip = () => ({ package: { ok: false, refused: true, error: 'r2_required' } });
    await pc.full();
    expect(pc.status).toContain('keinen Speicher für 3D-Pakete');
    await pc.next();
    await pc.next();
    expect(pc.extract).toBe('gone');
    expect(pc.status).toContain('keinen Speicher für 3D-Pakete');
  });
});

describe('a package with a damaged file on disk', () => {
  it('stays open for the next build and is given up after the third automatic run', async () => {
    pc.packages = () => [{ kind: 'item', total: 2, live: 1, damaged: ['gun'] }];
    await pc.full();
    expect(pc.extract).toBe('kept');
    expect(JSON.parse(pc.attempts!)).toMatchObject([{ attempts: 1, failed: ['gun'] }]);
    await pc.next();
    await pc.next();
    expect(pc.extract).toBe('gone');
    expect(pc.status).toContain('gun');
  });
});

describe('an extract without ships', () => {
  beforeEach(() => void (pc.hulls = () => ({ ok: true, ships: [] })));

  it('still sends the packages and notices what is lost', async () => {
    pc.packages = () => [{ kind: 'item', total: 2, live: 1, waiting: ['gun'] }];
    await pc.full();
    expect(pc.sent).toEqual([[]]);
    expect(pc.recorded).toEqual(['silhouettes']);
    pc.packages = () => [{ kind: 'item', total: 2, live: 2 }];
    await pc.next();
    expect(pc.recorded).toEqual(['silhouettes', 'hulls']);
  });

  it('and without packages has nothing to send', async () => {
    await pc.full();
    expect(pc.stages['skinsUpload']).toBe('skipped');
    expect(pc.recorded).toEqual(['silhouettes', 'hulls']);
  });
});

describe('a shutdown or pause', () => {
  it('during the hull upload leaves job and extract, and the resume finishes the rest', async () => {
    pc.duringUpload = () => {
      pc.job!.status = 'paused';
      return 'paused';
    };
    expect(await pc.full()).toBe('paused');
    expect(pc.job).toMatchObject({ status: 'paused', silhouettes: { status: 'done' } });
    expect(pc.extract).toBe('there');
    expect(pc.recorded).toEqual(['silhouettes']);

    pc.job!.status = 'running';
    pc.duringUpload = () => null;
    pc.outlines = () => {
      throw new Error('the outlines are on the server already');
    };
    expect(await pc.full()).toBe('done');
    expect(pc.recorded).toContain('hulls');
    expect(pc.job).toBeNull();
    expect(pc.extract).toBe('gone');
    expect(pc.attempts).toBeNull();
  });

  it.each<[string, World['outlines']]>([
    ['were uploaded with one missing', () => ({ ok: true, result: { failed: ['BIG'] } })],
    ['could not be built at all', () => ({ ok: false, error: 'crash' })],
  ])('after outlines that %s builds them again on the resume', async (_name, outlines) => {
    pc.outlines = outlines;
    pc.duringUpload = () => {
      pc.job!.status = 'paused';
      return 'paused';
    };
    expect(await pc.full()).toBe('paused');
    pc.job!.status = 'running';
    pc.duringUpload = () => null;
    expect(await pc.full()).toBe('done');
    expect(pc.recorded).toEqual(['hulls']);
    expect(pc.extract).toBe('kept');
    pc.outlines = () => ({ ok: true, result: { failed: [] } });
    await pc.next();
    expect(pc.recorded).toEqual(['hulls', 'silhouettes']);
    expect(pc.extract).toBe('gone');
  });

  it('keeps outlines the plan left out from being recorded by the resume', async () => {
    pc.duringUpload = () => {
      pc.job!.status = 'paused';
      return 'paused';
    };
    expect(await pc.full(['silhouettes'])).toBe('paused');
    pc.job!.status = 'running';
    pc.duringUpload = () => null;
    pc.outlines = () => {
      throw new Error('must not build');
    };
    expect(await pc.full()).toBe('done'); // a resume has no plan of its own
    expect(pc.recorded).toEqual(['hulls']);
    expect(pc.extract).toBe('gone');
  });

  it('during the outline build stops there', async () => {
    pc.outlines = () => ({ ok: false, error: 'paused' });
    expect(await pc.full()).toBe('paused');
    expect(pc.steps).toEqual(['silhouettes']);
    expect(pc.stages['silBuild']).toBe('paused');
    expect(pc.extract).toBe('there');
  });

  it('that arrives while the tools download starts no build', async () => {
    pc.job = { status: 'paused', silhouettes: { status: 'done' } };
    pc.hulls = () => {
      throw new Error('must not build');
    };
    expect(await pc.full()).toBe('paused');
    expect(pc.job).not.toBeNull();
  });

  it('during a continuation leaves it for the next start', async () => {
    pc.recorded = ['silhouettes'];
    pc.duringUpload = () => 'paused';
    expect(await pc.next()).toBe('paused');
    expect(pc.job).not.toBeNull();
    expect(pc.extract).toBe('there');
  });
});
