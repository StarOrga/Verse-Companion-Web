import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { createPauseControl } from '../src/lib/pause-control.js';
import { skinHooks } from '../src/lib/upload-hooks.js';
import { UploadJobStore, createJob } from '../src/lib/upload-job.js';
import { uploadSkins, uploadSkinsOutcome, type SkinUploadResult } from '../src/main/skin-ingest.js';

interface CatalogSkin {
  id: string;
  name: string;
  model?: string | null;
  icon?: string | null;
  error?: string;
}

/** One exported ship dir: `skins.json` plus a stand-in glb per built skin. */
async function makeShip(shipId: string, skins: CatalogSkin[]): Promise<string> {
  const dir = join(await mkdtemp(join(tmpdir(), 'sc-skins-')), shipId);
  await mkdir(join(dir, 'models'), { recursive: true });
  for (const s of skins) {
    if (s.model) await writeFile(join(dir, s.model), 'glb-bytes');
  }
  await writeFile(join(dir, 'skins.json'), JSON.stringify({ ship: shipId, skins }));
  return dir;
}

const exists = async (path: string): Promise<boolean> => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

const fetchMock = vi.fn();
/** SHA-256 of the stand-in glb bytes `makeShip` writes. */
const GLB_SHA = createHash('sha256').update('glb-bytes').digest('hex');

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Happy-path `ingest-skins` + storage responses. */
function stubHappyPath(): void {
  fetchMock.mockImplementation(async (url: string | URL) => {
    const href = String(url);
    if (href.includes('ingest-skins')) {
      return {
        ok: true,
        json: async () => ({
          uploads: [{ path: 'SHIP_A/standard.glb', token: 't', signedUrl: 'http://x/upload' }],
          count: 1,
        }),
      };
    }
    return { ok: true, json: async () => ({}) };
  });
}

describe('uploadSkins', () => {
  it('treats a ship with no built model as a successful no-op, not a failure', async () => {
    // A ship can still export nothing even after #512 tightened the manifest
    // gate (its materials resolve, its paints fail to build). Signing an empty
    // object list is a 400 from the function, so such a ship used to be
    // recorded as a failed ship — silently.
    const dir = await makeShip('SHIP_EMPTY', [{ id: 'standard', name: 'Standard', model: null }]);
    const logs: { message: string; level?: string }[] = [];

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_EMPTY', dir }], (message, level) =>
      logs.push({ message, level }),
    );

    expect(res).toEqual<SkinUploadResult[]>([
      { ok: true, ship_id: 'SHIP_EMPTY', uploaded: 0, committed: 0, empty: true },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    // Marked shipped, so a re-run does not reconsider it.
    expect(await exists(join(dir, '.uploaded'))).toBe(true);
    expect(logs.some((l) => l.level === 'error')).toBe(false);
  });

  it('uploads and commits a ship that did build a model', async () => {
    stubHappyPath();
    const dir = await makeShip('SHIP_A', [
      { id: 'standard', name: 'Standard', model: 'models/standard.glb' },
    ]);

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], () => {});

    expect(res[0]).toMatchObject({ ok: true, ship_id: 'SHIP_A', uploaded: 1, committed: 1 });
    expect(res[0]!.empty).toBeUndefined();
    expect(await exists(join(dir, '.uploaded'))).toBe(true);
  });

  it('ships the hull once and every other paint as an icon-only row', async () => {
    // Geometry-only export: one glb per ship, hung off the factory paint; the
    // other liveries are the official store icon and nothing else.
    const bodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      const href = String(url);
      if (href.includes('ingest-skins')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        bodies.push(body);
        const objects = (body['objects'] as { skin_id: string; ext: string }[] | undefined) ?? [];
        return {
          ok: true,
          json: async () => ({
            uploads: objects.map((o) => ({
              path: `SHIP_A/${o.skin_id}.${o.ext}`,
              token: 't',
              signedUrl: 'http://x/upload',
            })),
            count: 2,
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    const dir = await makeShip('SHIP_A', [
      { id: 'standard', name: 'Standard', model: 'models/standard.glb', icon: null },
      { id: 'pirate', name: 'Pirate', model: null, icon: 'icons/pirate.webp' },
      { id: 'bare', name: 'Bare', model: null, icon: null },
    ]);
    await mkdir(join(dir, 'icons'), { recursive: true });
    await writeFile(join(dir, 'icons', 'pirate.webp'), 'webp-bytes');

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], () => {});

    expect(res[0]).toMatchObject({ ok: true, uploaded: 2, committed: 2 });
    expect(bodies[0]!['objects']).toEqual([
      { skin_id: 'standard', ext: 'glb', sha256: GLB_SHA },
      { skin_id: 'pirate', ext: 'webp' },
    ]);
    const rows = bodies[1]!['skins'] as { skin_id: string; has_model: boolean; has_icon: boolean }[];
    expect(rows.map((r) => [r.skin_id, r.has_model, r.has_icon])).toEqual([
      ['standard', true, false],
      ['pirate', false, true],
    ]);
  });

  it('leaves both entries of a skin id listed twice out of the commit and warns (#383)', async () => {
    // Both took the same icon row in an older extract, so neither name is known
    // to own that icon — committing the first would show the wrong livery.
    const bodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      const href = String(url);
      if (href.includes('ingest-skins')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        bodies.push(body);
        const objects = (body['objects'] as { skin_id: string; ext: string }[] | undefined) ?? [];
        return {
          ok: true,
          json: async () => ({
            uploads: objects.map((o) => ({ path: `SHIP_A/${o.skin_id}.${o.ext}`, token: 't', signedUrl: 'http://x/upload' })),
            count: 2,
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    const dir = await makeShip('SHIP_A', [
      { id: 'standard', name: 'Standard', model: 'models/standard.glb', icon: null },
      { id: 'retaliator_invictus_grey', name: 'Invictus Blue and Gold', model: null, icon: 'icons/g.webp' },
      { id: 'retaliator_invictus_grey', name: 'Grey', model: null, icon: 'icons/g.webp' },
    ]);
    await mkdir(join(dir, 'icons'), { recursive: true });
    await writeFile(join(dir, 'icons', 'g.webp'), 'webp-bytes');
    const logs: { message: string; level?: string }[] = [];

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], (message, level) =>
      logs.push({ message, level }),
    );

    expect(res[0]).toMatchObject({ ok: true, committed: 2 });
    const rows = bodies[1]!['skins'] as { skin_id: string; name: string }[];
    expect(rows.map((r) => [r.skin_id, r.name])).toEqual([['standard', 'Standard']]);
    expect(logs.some((l) => l.level === 'warn' && l.message.includes('retaliator_invictus_grey ×2'))).toBe(true);
  });

  it('logs a failing ship instead of dropping the reason on the floor', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: 'forbidden' }) });
    const dir = await makeShip('SHIP_A', [
      { id: 'standard', name: 'Standard', model: 'models/standard.glb' },
    ]);
    const logs: { message: string; level?: string }[] = [];

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], (message, level) =>
      logs.push({ message, level }),
    );

    expect(res[0]).toMatchObject({ ok: false, ship_id: 'SHIP_A', error: 'forbidden' });
    expect(logs).toContainEqual({ message: 'SHIP_A: sign failed — forbidden', level: 'error' });
    expect(await exists(join(dir, '.uploaded'))).toBe(false);
  });

  it('names the server message next to the code when a commit is refused', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      if (!String(url).includes('ingest-skins')) return { ok: true, json: async () => ({}) };
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body['action'] === 'commit') {
        return {
          ok: false,
          status: 500,
          json: async () => ({ error: 'commit_failed', message: 'ON CONFLICT DO UPDATE command cannot affect row a second time' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ uploads: [{ path: 'SHIP_A/standard.glb', token: 't', signedUrl: 'http://x/upload' }] }),
      };
    });
    const dir = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const logs: { message: string; level?: string }[] = [];

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], (message, level) => logs.push({ message, level }));

    // The tally keeps the bare code; the log line carries the cause.
    expect(res[0]).toMatchObject({ ok: false, error: 'commit_failed' });
    expect(logs).toContainEqual({
      message: 'SHIP_A: commit failed after 1 object(s) — commit_failed: ON CONFLICT DO UPDATE command cannot affect row a second time',
      level: 'error',
    });
  });

  it('leaves a skin id listed twice out of the commit instead of failing the ship (LIVE 4.10.3)', async () => {
    const bodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      if (!String(url).includes('ingest-skins')) return { ok: true, json: async () => ({}) };
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      const objects = (body['objects'] as { skin_id: string; ext: string }[] | undefined) ?? [];
      return {
        ok: true,
        status: 200,
        json: async () => ({
          uploads: objects.map((o) => ({ path: `SHIP_A/${o.skin_id}.${o.ext}`, token: 't', signedUrl: 'http://x/upload' })),
          count: 2,
        }),
      };
    });
    const dir = await makeShip('SHIP_A', [
      { id: 'standard', name: 'Standard', model: 'models/standard.glb' },
      { id: 'invictus_grey', name: 'Invictus Blue and Gold', model: null, icon: 'icons/invictus_grey.webp' },
      { id: 'camo', name: 'Twilight', model: null, icon: 'icons/camo.webp' },
      { id: 'invictus_grey', name: 'Grey', model: null, icon: 'icons/invictus_grey.webp' },
    ]);
    await mkdir(join(dir, 'icons'), { recursive: true });
    await writeFile(join(dir, 'icons', 'invictus_grey.webp'), 'webp-bytes');
    await writeFile(join(dir, 'icons', 'camo.webp'), 'webp-bytes');
    const logs: { message: string; level?: string }[] = [];

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], (message, level) => logs.push({ message, level }));

    expect(res[0]).toMatchObject({ ok: true, ship_id: 'SHIP_A' });
    const rows = bodies.find((b) => b['action'] === 'commit')!['skins'] as { skin_id: string }[];
    expect(rows.map((r) => r.skin_id)).toEqual(['standard', 'camo']);
    expect(logs.some((l) => l.level === 'warn' && l.message.includes('invictus_grey ×2'))).toBe(true);
    expect(await exists(join(dir, '.uploaded'))).toBe(true);
  });

  it('retries a commit the function refused as transient (R2 hiccup) and ships the ship', async () => {
    // #365: an R2 failure while checking or pruning used to be a 500 and the
    // ship stayed missing for the whole run.
    let commits = 0;
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      const href = String(url);
      if (href.includes('ingest-skins')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body['action'] === 'commit' && ++commits < 3) {
          return { ok: false, status: 503, json: async () => ({ error: 'commit_failed', transient: true }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            uploads: [{ path: 'SHIP_A/standard.glb', token: 't', signedUrl: 'http://x/upload' }],
            count: 1,
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    const dir = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const sleeps: number[] = [];

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], () => {}, {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    expect(commits).toBe(3);
    expect(sleeps).toEqual([500, 1000]);
    expect(res[0]).toMatchObject({ ok: true, ship_id: 'SHIP_A', committed: 1 });
    expect(await exists(join(dir, '.uploaded'))).toBe(true);
  });

  it('gives up after the retries and reports the transient code, and never retries a plain 500', async () => {
    let calls = 0;
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      if (!String(url).includes('ingest-skins')) return { ok: true, json: async () => ({}) };
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls++;
      if (body['ship_id'] === 'SHIP_A') {
        return { ok: false, status: 503, json: async () => ({ error: 'sign_failed', transient: true }) };
      }
      return { ok: false, status: 500, json: async () => ({ error: 'sign_failed' }) };
    });
    const a = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const b = await makeShip('SHIP_B', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);

    const res = await uploadSkins(
      'jwt',
      [
        { shipId: 'SHIP_A', dir: a },
        { shipId: 'SHIP_B', dir: b },
      ],
      () => {},
      { sleep: async () => {} },
    );

    // SHIP_A: 1 try + 3 retries; SHIP_B: the plain 500 once.
    expect(calls).toBe(5);
    expect(res.map((r) => [r.ship_id, r.ok, r.error])).toEqual([
      ['SHIP_A', false, 'sign_failed'],
      ['SHIP_B', false, 'sign_failed'],
    ]);
  });

  it('stops at the first ship when the R2 cost gate is closed, with one log line', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: 'r2_usage_unknown' }) });
    const a = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const b = await makeShip('SHIP_B', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const logs: { message: string; level?: string }[] = [];

    const res = await uploadSkins(
      'jwt',
      [
        { shipId: 'SHIP_A', dir: a },
        { shipId: 'SHIP_B', dir: b },
      ],
      (message, level) => logs.push({ message, level }),
    );

    const signCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('ingest-skins'));
    expect(signCalls.length).toBe(1);
    expect(res.length).toBe(1);
    expect(res[0]).toMatchObject({ ok: false, ship_id: 'SHIP_A', gate: 'r2_usage_unknown' });
    const errors = logs.filter((l) => l.level === 'error');
    expect(errors.length).toBe(1);
    expect(errors[0]?.message).toContain('r2_usage_unknown');
    expect(errors[0]?.message).toContain('1 ship(s) not attempted');
    expect(await exists(join(a, '.uploaded'))).toBe(false);
    expect(await exists(join(b, '.uploaded'))).toBe(false);
  });

  it('reuses a shared hull the function already stores: no PUT, hash on the commit row', async () => {
    const bodies: Record<string, unknown>[] = [];
    const puts: string[] = [];
    fetchMock.mockImplementation(async (url: string | URL, init?: { method?: string; body?: unknown }) => {
      const href = String(url);
      if (href.includes('ingest-skins')) {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return {
          ok: true,
          json: async () => ({
            uploads: [{ path: `_hulls/${GLB_SHA}.glb`, token: '', signedUrl: '', exists: true }],
            count: 1,
          }),
        };
      }
      if (init?.method === 'PUT') puts.push(href);
      return { ok: true, json: async () => ({}) };
    });
    const dir = await makeShip('SHIP_B', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const logs: string[] = [];

    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_B', dir }], (m) => logs.push(m));

    expect(res[0]).toMatchObject({ ok: true, uploaded: 0, committed: 1 });
    expect(puts).toEqual([]);
    const rows = bodies[1]!['skins'] as { skin_id: string; model_sha256?: string }[];
    expect(rows[0]).toMatchObject({ skin_id: 'standard', model_sha256: GLB_SHA });
    expect(logs.some((m) => m.includes('reused 1 shared 3D model'))).toBe(true);
  });

  it('reports progress for every ship, whatever its outcome', async () => {
    stubHappyPath();
    const built = await makeShip('SHIP_A', [
      { id: 'standard', name: 'Standard', model: 'models/standard.glb' },
    ]);
    const empty = await makeShip('SHIP_EMPTY', [{ id: 'standard', name: 'Standard', model: null }]);
    const seen: [number, number, string][] = [];

    await uploadSkins(
      'jwt',
      [
        { shipId: 'SHIP_A', dir: built },
        { shipId: 'SHIP_EMPTY', dir: empty },
      ],
      () => {},
      { onProgress: (done, total, shipId) => seen.push([done, total, shipId]) },
    );

    expect(seen).toEqual([
      [1, 2, 'SHIP_A'],
      [2, 2, 'SHIP_EMPTY'],
    ]);
  });

  it('reports its own progress for the armor packages that follow the ships', async () => {
    // The package phase runs after the last ship inside the same call. Without
    // its own counter the card sat on "312 / 312" for hours and read as hung.
    stubHappyPath();
    const ship = await makeShip('SHIP_EMPTY', [{ id: 'standard', name: 'Standard', model: null }]);
    const root = join(ship, '..');
    const classes = ['armor_a', 'armor_b', 'armor_c', 'armor_d', 'armor_e', 'armor_f'];
    for (const c of classes) {
      const dir = join(root, '_armor', c);
      await mkdir(dir, { recursive: true });
      const manifest = JSON.stringify({ kind: 'armor', entity_class: c });
      await writeFile(join(dir, 'package.json'), manifest);
      // Already uploaded in a prior run: cached, no network round trip.
      await writeFile(join(dir, '.package-uploaded'), createHash('sha256').update(manifest).digest('hex'));
    }
    const seen: [string, number, number][] = [];

    await uploadSkins('jwt', [{ shipId: 'SHIP_EMPTY', dir: ship }], () => {}, {
      onPackageProgress: (kind, done, total) => seen.push([kind, done, total]),
    });

    expect(seen[0]).toEqual(['armor', 0, 6]);
    expect(seen.map(([, done]) => done)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(seen.every(([kind, , total]) => kind === 'armor' && total === 6)).toBe(true);
  });
});

describe('a resumed upload', () => {
  it('sends a ship that was built again since the job uploaded it', async () => {
    stubHappyPath();
    let file: string | null = null;
    const store = new UploadJobStore({ read: () => file, write: (t) => void (file = t), remove: () => void (file = null) });
    const job = createJob('job-1', '/out', { channel: 'LIVE', patchVersion: '4.0', buildNumber: '1' }, 0);
    store.save({ ...job, skins: { status: 'running', doneShips: ['SHIP_A'] } });
    // The rebuild with a hull left no `.uploaded` behind.
    const dir = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);

    const first = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], () => {}, skinHooks(store));
    expect(first[0]).toMatchObject({ ok: true, uploaded: 1 });
    expect(first[0]!.cached).toBeUndefined();
    const again = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], () => {}, skinHooks(store));
    expect(again[0]).toMatchObject({ ok: true, cached: true, uploaded: 0 });
  });
});

describe('uploadSkinsOutcome', () => {
  it('answers a pause or a discard as such, never with an empty result list', async () => {
    const dir = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const ships = [{ shipId: 'SHIP_A', dir }];
    const paused = createPauseControl('paused');
    expect(await uploadSkinsOutcome('jwt', ships, () => {}, { control: paused })).toEqual({ interrupted: 'paused' });
    const cancelled = createPauseControl('cancelled');
    expect(await uploadSkinsOutcome('jwt', ships, () => {}, { control: cancelled })).toEqual({ interrupted: 'cancelled' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hands the results through when nothing interrupted it', async () => {
    const dir = await makeShip('SHIP_EMPTY', [{ id: 'standard', name: 'Standard', model: null }]);
    expect(await uploadSkinsOutcome('jwt', [{ shipId: 'SHIP_EMPTY', dir }], () => {})).toEqual({
      interrupted: null,
      results: [expect.objectContaining({ ok: true, empty: true })],
      packages: [],
    });
  });

  it('counts the FPS / item / armor packages that did not go live', async () => {
    const ship = await makeShip('SHIP_EMPTY', [{ id: 'standard', name: 'Standard', model: null }]);
    // One folder without a manifest (nothing to send) and one whose manifest is broken.
    await mkdir(join(ship, '..', '_items', 'fine'), { recursive: true });
    await mkdir(join(ship, '..', '_items', 'broken'), { recursive: true });
    await writeFile(join(ship, '..', '_items', 'broken', 'package.json'), '{ not json');
    const outcome = await uploadSkinsOutcome('jwt', [{ shipId: 'SHIP_EMPTY', dir: ship }], () => {});
    expect(outcome).toMatchObject({ interrupted: null, packages: [{ kind: 'item', total: 2, live: 1 }] });
  });

  it('sends no package that lacks parts, and does not count it: the build named it already', async () => {
    const ship = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: null }]);
    await writeFile(join(ship, '.uploaded'), 'SHIP_A 1 rows');
    const gun = join(ship, '..', '_items', 'gun');
    await mkdir(gun, { recursive: true });
    for (const dir of [ship, gun]) {
      await writeFile(join(dir, 'package.json'), '{ "parts": {} }');
      await writeFile(join(dir, 'package.retry'), 'Data/b.cgf');
    }
    const logs: string[] = [];
    const outcome = await uploadSkinsOutcome('jwt', [{ shipId: 'SHIP_A', dir: ship }], (m) => void logs.push(m));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      interrupted: null,
      results: [{ ok: true, cached: true, package: { ok: true, incomplete: true } }],
      packages: [{ kind: 'item', total: 0, live: 0 }],
    });
    expect(logs.filter((l) => l.includes('lacks parts'))).toHaveLength(2);
  });

  it('still sends the FPS / item / armor packages of a run in which every ship failed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sc-skins-'));
    await mkdir(join(root, '_items', 'gun'), { recursive: true });
    await writeFile(join(root, '_items', 'gun', 'package.json'), '{ not json');
    const outcome = await uploadSkinsOutcome('jwt', [], () => {}, { exportRoot: root });
    expect(outcome).toMatchObject({ interrupted: null, results: [], packages: [{ kind: 'item', total: 1 }] });
  });

  it.each([
    [400, true], [404, true], [409, true], [413, true], [501, true],
    [401, false], [403, false], [408, false], [429, false], [500, false], [503, false],
  ])('a sign call answered with %i is final: %s', async (status, final) => {
    fetchMock.mockImplementation(async () => ({ ok: false, status, json: async () => ({ error: 'nope' }) }));
    const dir = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const res = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], () => {}, { sleep: async () => {} });
    expect(res[0]).toMatchObject({ ok: false, error: 'nope' });
    expect(res[0]!.refused).toBe(final ? true : undefined);
  });

  it.each<[string, string | null, string]>([
    ['is gone', null, 'package'],
    ['has the wrong size', 'half', 'package'],
    ['is fine but the manifest is cut off', 'whole', '{ "schemaVersion": 1,'],
  ])('has a package built again whose part file %s', async (_name, part, manifest) => {
    const root = await mkdtemp(join(tmpdir(), 'sc-skins-'));
    const gun = join(root, '_items', 'gun');
    const sha = 'a'.repeat(64);
    const file = join(root, '_parts', `${sha}.glb`);
    await mkdir(gun, { recursive: true });
    await mkdir(join(root, '_parts'));
    if (part) await writeFile(file, part);
    const good = JSON.stringify({ schemaVersion: 1, kind: 'item', entity: { className: 'gun' }, root: { sha256: sha, bytes: 5 }, parts: {} });
    await writeFile(join(gun, 'package.json'), manifest === 'package' ? good : manifest);
    fetchMock.mockImplementation(async (_url: string, init?: { body?: unknown }) => ({
      ok: true,
      status: 200,
      json: async () => ({ uploads: (JSON.parse(String(init?.body)) as { objects?: object[] }).objects?.map((o) => ({ ...o, signedUrl: 'http://x/up' })) }),
    }));
    const outcome = await uploadSkinsOutcome('jwt', [], () => {}, { exportRoot: root });
    expect(outcome).toMatchObject({ packages: [{ kind: 'item', total: 1, live: 0, damaged: ['gun'], waiting: [] }] });
    // What the build looks at: the marker, and no file under the name of the part it would reuse.
    expect(await exists(join(gun, 'package.retry'))).toBe(true);
    expect(await exists(file)).toBe(part === 'whole');
  });

  it('asks a server without storage for packages once, and names every one as refused', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sc-skins-'));
    for (const n of Array.from({ length: 12 }, (_, i) => `gun_${i}`)) {
      await mkdir(join(root, '_items', n), { recursive: true });
      await writeFile(join(root, '_items', n, 'package.json'), JSON.stringify({ schemaVersion: 1, kind: 'item', entity: { className: n }, parts: {} }));
    }
    fetchMock.mockImplementation(async () => ({ ok: false, status: 501, json: async () => ({ error: 'r2_required' }) }));
    const outcome = await uploadSkinsOutcome('jwt', [], () => {}, { exportRoot: root });
    if (outcome.interrupted) throw new Error('unreachable');
    expect(outcome.packages[0]).toMatchObject({ total: 12, live: 0, noStorage: true });
    expect(outcome.packages[0]!.refused).toHaveLength(12);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(4); // the ones already under way
  });

  it('tells a failure on this PC from one that waits for the server', async () => {
    const parts = [{ id: 'red', name: 'Red', icon: 'icons/red.webp' }, { id: 'standard', name: 'Standard', model: 'models/standard.glb' }];
    const noIcon = await makeShip('SHIP_A', parts);
    const noHull = await makeShip('SHIP_B', parts);
    await rm(join(noHull, 'models', 'standard.glb'));
    const cutOff = await makeShip('SHIP_C', parts);
    await writeFile(join(cutOff, 'skins.json'), '{ "ship":');
    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ uploads: ['red.webp', 'standard.glb'].map((f) => ({ path: `SHIP_A/${f}`, token: 't', signedUrl: 'http://x/up' })) }),
    }));
    for (const [shipId, dir] of [['SHIP_A', noIcon], ['SHIP_B', noHull], ['SHIP_C', cutOff]] as const) {
      const [r] = await uploadSkins('jwt', [{ shipId, dir }], () => {});
      expect(r, shipId).toMatchObject({ ok: false, damaged: true });
    }
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const [offline] = await uploadSkins('jwt', [{ shipId: 'SHIP_D', dir: await makeShip('SHIP_D', parts) }], () => {});
    expect(offline!.ok).toBe(false);
    expect(offline!.damaged).toBeUndefined();
  });

  it.each([true, false])('sends the icons of a ship without a hull only to a function that keeps the live one: %s', async (knows) => {
    const bodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      if (String(url).includes('ingest-skins')) bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return {
        ok: true,
        status: 200,
        json: async () => ({ uploads: [{ path: 'SHIP_A/red.webp', token: 't', signedUrl: 'http://x/up' }], count: 1, ...(knows ? { keep_model: true } : {}) }),
      };
    });
    const dir = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: null, error: 'converter crashed' }, { id: 'red', name: 'Red', icon: 'icons/red.webp' }]);
    await mkdir(join(dir, 'icons'));
    await writeFile(join(dir, 'icons', 'red.webp'), 'webp');
    await writeFile(join(dir, 'package.json'), JSON.stringify({ schemaVersion: 1, kind: 'ship', entity: { className: 'SHIP_A' }, root: null, parts: {} }));
    for (let run = 0; run < 2; run++) {
      const [r] = await uploadSkins('jwt', [{ shipId: 'SHIP_A', dir }], () => {});
      expect(r!.ok).toBe(true);
      expect(r!.package).toBeUndefined();
    }
    expect(bodies.every((b) => b['keep_model'] === true)).toBe(true);
    // Known: sent once and marked. Unknown: only asked, and asked again next time.
    expect(bodies.map((b) => b['action'])).toEqual(knows ? ['sign', 'commit'] : ['sign', 'sign']);
    expect(await exists(join(dir, '.uploaded'))).toBe(knows);
  });

  it('names a package and a file the server refused for good', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: { body?: unknown }) => {
      if (!String(url).includes('ingest-skins')) return { ok: false, status: 413, json: async () => ({}) };
      if (String(init?.body).includes('package_')) return { ok: false, status: 400, json: async () => ({ error: 'invalid_body' }) };
      return { ok: true, status: 200, json: async () => ({ uploads: [{ path: 'SHIP_A/standard.glb', token: 't', signedUrl: 'http://x/upload' }] }) };
    });
    const dir = await makeShip('SHIP_A', [{ id: 'standard', name: 'Standard', model: 'models/standard.glb' }]);
    const gun = join(dir, '..', '_items', 'gun');
    await mkdir(gun, { recursive: true });
    await writeFile(join(gun, 'package.json'), JSON.stringify({ schemaVersion: 1, kind: 'item', entity: { className: 'gun' }, parts: {} }));
    const outcome = await uploadSkinsOutcome('jwt', [{ shipId: 'SHIP_A', dir }], () => {});
    expect(outcome).toMatchObject({
      results: [{ ok: false, refused: true, error: expect.stringContaining('413') }],
      packages: [{ kind: 'item', total: 1, live: 0, refused: ['gun'] }],
    });
  });
});
