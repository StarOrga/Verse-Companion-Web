import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { AccountPrefsService } from '../../core/account-prefs.service';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { NewsService } from '../../news/news.service';
import { CodexBuildDiffService } from '../codex-build-diff.service';
import { CodexService, type CodexListRow } from '../codex.service';
import { UpcomingShipsService } from '../upcoming-ships.service';
import { LandingPaint } from './codex-landing-data.types';
import {
  CodexLandingDataService,
  classCohort,
  dedupeByName,
  entryName,
  factsFor,
  landingName,
  namedRows,
  withClassStats,
  isNewPaint,
  overviewFor,
  paintRecency,
  freshPool, pickNewest, withoutRefiled,
  earlierLabel,
  pickPatchThread,
  sortPaints,
  topValuesFor,
  MAX_TOP_VALUES,
  NEW_PAINT_DAYS,
} from './codex-landing-data.service';

const paint = (id: string, name: string, recencyAt: string): LandingPaint => ({
  id,
  name,
  imageUrl: 'https://x/y.jpg',
  rsiUrl: null,
  recencyAt,
  isNew: false,
});

describe('codex-landing-data pure helpers', () => {
  it('pickNewest prefers the first class that is new in this patch', () => {
    expect(pickNewest(['a', 'b', 'c'], new Set(['c']))).toBe('c');
    expect(pickNewest(['a', 'b'], new Set())).toBe('a');
    expect(pickNewest([], new Set())).toBeNull();
  });

  it('freshPool lists new before updated and never counts a new row as updated', () => {
    const row = (classNameSlug: string) => ({ classNameSlug }) as CodexListRow;
    const rows = [row('a'), row('b'), row('c'), row('d')];
    const pool = freshPool('tool', rows, new Set(['c']), new Set(['a', 'c', 'gone']));
    expect(pool.fresh.map((r) => r.classNameSlug)).toEqual(['c', 'a']);
    expect([...pool.added]).toEqual(['c']);
    expect([...pool.updated]).toEqual(['a']);
  });

  it('a re-filed record of a known ship and a Wikelo edition are no new ships (#569)', () => {
    const row = (classNameSlug: string, nameLocalized: string) => ({ classNameSlug, nameLocalized }) as CodexListRow;
    const added = new Set(['DRAK_Command_Module_Collector_Industrial', 'DRAK_Ironclad_Collector_Industrial', 'ORIG_m60']);
    const rows = withoutRefiled(
      [
        row('DRAK_Command_Module_Collector_Industrial', 'Drake Command Module'),
        row('DRAK_Ironclad_Collector_Industrial', 'Drake Ironclad Wikelo Work Special'),
        row('ORIG_m60', 'Origin M60'),
        row('DRAK_Command_Module', 'Drake Command Module'),
        row('AEGS_Gladius', 'Aegis Gladius'),
      ],
      added,
    );
    const pool = freshPool('ship', rows, added, new Set(['DRAK_Command_Module']));
    expect([...pool.added]).toEqual(['ORIG_m60']);
    expect([...pool.editions]).toEqual(['DRAK_Ironclad_Collector_Industrial']);
    expect([...pool.updated]).toEqual(['DRAK_Command_Module']);
    expect(pool.fresh.map((r) => r.classNameSlug)).toEqual(['ORIG_m60', 'DRAK_Ironclad_Collector_Industrial', 'DRAK_Command_Module']);
  });

  it('topValuesFor ships: curated order, skips missing and zero, caps at 7', () => {
    const v = topValuesFor('ship', { flight: { scmSpeed: 210, maxSpeed: 0 }, hull: { hp: 5000, mass: null }, cargoScu: 4, crew: { size: 1 } });
    expect(v.map((x) => x.key)).toEqual(['flight.scmSpeed', 'hull.hp', 'cargoScu', 'crew.size']);
    expect(v[0].unit).toBe('m/s');
  });

  it('topValuesFor other kinds: weaponParams then stats, no energy plumbing, max 7', () => {
    const weaponParams: Record<string, number> = {};
    for (let i = 0; i < 10; i++) weaponParams['p' + i] = i + 1;
    expect(topValuesFor('fpsWeapon', { weaponParams }).length).toBe(MAX_TOP_VALUES);
    const v = topValuesFor('component', { stats: { ItemResourceComponentParams: { 'online.x': 5 }, SHealthComponentParams: { Health: 90 } } });
    expect(v).toEqual([{ key: 'stats.SHealthComponentParams.Health', value: 90, unit: null }]);
    expect(topValuesFor('tool', null)).toEqual([]);
  });

  it('topValuesFor drops physics plumbing (mass, damping, collision log) from the sheet', () => {
    const v = topValuesFor('fpsWeapon', {
      stats: { SEntityPhysicsControllerParams: { Mass: 4.65, Damping: 0.01, DampingZeroG: 0.01, MaxLoggedCollisions: 1 }, SAmmoContainerParams: { MaxAmmoCount: 15 } },
    });
    expect(v.map((x) => x.key)).toEqual(['stats.SAmmoContainerParams.MaxAmmoCount']);
  });

  it('overviewFor follows the brief per category', () => {
    const row = { size: 2, grade: 'A', subType: 'Rifle', attachType: 'Char_Armor_Helmet', weaponClass: 'FPS', componentKind: 'Shield', role: null };
    expect(overviewFor('fpsWeapon', row, 'Behring', null).map((f) => f.id)).toEqual(['type', 'size', 'manufacturer']);
    expect(overviewFor('armor', row, 'CDS', null)[0]).toEqual({ id: 'part', value: 'Helmet' });
    expect(overviewFor('component', row, 'X', null).map((f) => f.value)).toEqual(['Shield', 'S2', 'A']);
    expect(overviewFor('ship', row, 'Aegis', 'Fighter').map((f) => f.id)).toEqual(['role', 'size', 'manufacturer']);
  });

  it('paints: recency fallback, newest-first stable order, neu flag window', () => {
    expect(paintRecency(null, '2026-01-01')).toBe('2026-01-01');
    expect(paintRecency('2026-02-01', '2026-01-01')).toBe('2026-02-01');
    const sorted = sortPaints([paint('1', 'B', '2026-01-01'), paint('2', 'A', '2026-03-01'), paint('3', 'C', '2026-03-01')]);
    expect(sorted.map((p) => p.id)).toEqual(['2', '3', '1']);
    const now = Date.parse('2026-10-29T00:00:00Z');
    expect(isNewPaint('2026-10-20T00:00:00Z', now)).toBe(true);
    expect(isNewPaint(new Date(now - (NEW_PAINT_DAYS + 1) * 86_400_000).toISOString(), now)).toBe(false);
    expect(isNewPaint('garbage', now)).toBe(false);
  });

  it('pickPatchThread: exact thread, else the line\'s live thread, else null', () => {
    const groups = [
      {
        line: '4.4',
        entries: [
          { version: '4.4.1', stage: 'live', item: { url: 'https://rsi/441' } },
          { version: '4.4.0', stage: 'ptu', item: { url: 'https://rsi/440ptu' } },
        ],
      },
    ];
    expect(pickPatchThread(groups, '4.4.0')).toEqual({ url: 'https://rsi/440ptu', exact: true });
    expect(pickPatchThread(groups, '4.4.2')).toEqual({ url: 'https://rsi/441', exact: false });
    expect(pickPatchThread(groups, '4.5.0')).toBeNull();
  });

  it('pickPatchThread: our "5.0.0" is RSI\'s "5.0", and its release notes come before hotfixes and test builds', () => {
    const e = (version: string, stage: string, id: string, hotfix = false) => ({ version, stage, hotfix, item: { url: `https://rsi/${id}` } });
    const groups = [{ line: '5.0', entries: [e('5.0', 'live', 'hotfix', true), e('5.0', 'live', 'notes'), e('5.0', 'ptu', 'ptu')] }];
    expect(pickPatchThread(groups, '5.0.0')).toEqual({ url: 'https://rsi/notes', exact: true });
  });

  it('earlierLabel: the patch, or the exact release while it belongs to the current patch', () => {
    expect(earlierLabel('4.10.3', '5.0.0')).toBe('4.10');
    expect(earlierLabel('4.10.2', '4.10.3')).toBe('4.10.2');
  });
});

describe('dedupeByName', () => {
  const r = (classNameSlug: string, nameLocalized: string | null) => ({ classNameSlug, nameLocalized });

  it('keeps the flyable row of a showroom copy, in first-occurrence position', () => {
    const rows = [r('A_Display', 'Alpha'), r('B', 'Beta'), r('A', 'Alpha')];
    expect(dedupeByName(rows).map((x) => x.classNameSlug)).toEqual(['A', 'B']);
  });

  it('keeps distinct names and rows without a name', () => {
    const rows = [r('X', null), r('Y', null), r('Z', 'Zed')];
    expect(dedupeByName(rows).length).toBe(3);
  });
});

describe('names on the landing (#360)', () => {
  const r = (classNameSlug: string, nameLocalized: string | null) => ({ classNameSlug, nameLocalized });

  it('takes a real display name, never a missing name, an @-key, the "!" marker or the class name', () => {
    expect(landingName(r('GRIN_TractorBeam_S1', 'SureGrip S1 Tractor Beam'))).toBe('SureGrip S1 Tractor Beam');
    expect(landingName(r('ANVL_Liberator_Thruster_Main', null))).toBeNull();
    expect(landingName(r('asad_rifle_energy_01', '@item_Nameasad_rifle_energy_01'))).toBeNull();
    expect(landingName(r('X_Armor', '! GERMAN TRANSLATION NOT FOUND !'))).toBeNull();
    expect(landingName(r('DRAK_Marauder', 'drak_marauder'))).toBeNull();
    expect(landingName(r('X', '   '))).toBeNull();
  });

  it('outside ships drops unnamed records; ships stay and fall back to a humanised name', () => {
    const rows = [r('ANVL_Liberator_Thruster_Main', null), r('GRIN_TractorBeam_S1', 'SureGrip S1 Tractor Beam')];
    expect(namedRows('component', rows).map((x) => x.classNameSlug)).toEqual(['GRIN_TractorBeam_S1']);
    expect(namedRows('tool', rows).length).toBe(1);
    expect(namedRows('ship', [r('ANVL_Liberator', null), r('RSI_Galaxy', 'RSI Galaxy')]).length).toBe(2);
    expect(entryName(r('ANVL_Liberator', null))).toBe('ANVL Liberator');
    expect(entryName(r('RSI_Galaxy', 'RSI Galaxy'))).toBe('RSI Galaxy');
  });
});

describe('class comparison + size facts', () => {
  const row = (role: string | null, size: number | null, payload: unknown) => ({ role, size, classNameSlug: 'x', payload });

  it('classCohort: same role (ships) / same size (others), whole category when the group is small', () => {
    const rows = [row('fighter', 1, {}), row('fighter', 1, {}), row('fighter', 2, {}), row('hauler', 2, {})];
    expect(classCohort('ship', { role: 'fighter', size: null }, rows).length).toBe(3);
    expect(classCohort('ship', { role: 'hauler', size: null }, rows).length).toBe(4);
    expect(classCohort('component', { role: null, size: 2 }, rows).length).toBe(4);
    expect(classCohort('component', { role: null, size: null }, rows).length).toBe(4);
  });

  it('classCohort: a ship whose role is too small compares with ships of similar length, not the fleet', () => {
    const len = (role: string, length: number) => row(role, null, { dimensions: { length } });
    const rows = [len('stalker', 22), len('touring', 25), len('fighter', 18), len('fighter', 20), len('capital', 155), len('capital', 270)];
    const cohort = classCohort('ship', { role: 'stalker', size: null, payload: { dimensions: { length: 22 } } }, rows);
    expect(cohort.map((r) => (r.payload as { dimensions: { length: number } }).dimensions.length)).toEqual([22, 25, 18, 20]);
  });

  it('withClassStats: mean + max over members that carry the value, direction per ship value', () => {
    const cohort = [{ payload: { hull: { hp: 100 } } }, { payload: { hull: { hp: 300 } } }, { payload: { hull: {} } }];
    const [hull, mass] = withClassStats('ship', [
      { key: 'hull.hp', value: 300, unit: 'hp' },
      { key: 'hull.mass', value: 5, unit: 'kg' },
    ], cohort);
    expect(hull.classAvg).toBe(200);
    expect(hull.classMax).toBe(300);
    expect(hull.higherIsBetter).toBe(true);
    expect(mass.classAvg).toBeNull();
    expect(mass.higherIsBetter).toBeNull();
    expect(withClassStats('tool', [{ key: 'weaponParams.a', value: 1, unit: null }], [])[0].higherIsBetter).toBeNull();
  });

  it('factsFor: L/W/H for ships, size class for the rest, unknown facts left out', () => {
    expect(factsFor('ship', { dimensions: { length: 22.5, width: 16, height: 0 } }, null).map((f) => f.id)).toEqual(['length', 'width']);
    expect(factsFor('ship', null, null)).toEqual([]);
    expect(factsFor('component', null, 2)).toEqual([{ id: 'size', value: 'S2' }]);
    expect(factsFor('tool', null, null)).toEqual([]);
  });
});

describe('CodexLandingDataService: opening the landing', () => {
  it('reads each catalogue once although the rotation and the list both start before the build is known', async () => {
    const build = signal<{ id: string; patchVersion: string } | null>(null);
    let loading: Promise<unknown> | null = null;
    const loadCurrentBuild = () =>
      (loading ??= new Promise((r) => setTimeout(r)).then(() => {
        build.set({ id: 'b1', patchVersion: '4.4.0' });
        return build();
      }));
    const listByKind = vi.fn(async () => {
      await loadCurrentBuild();
      return { rows: [] as CodexListRow[] };
    });
    const listFpsCatalog = vi.fn(async () => {
      await loadCurrentBuild();
      return [] as CodexListRow[];
    });
    const none = () => Promise.resolve([]);
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: CodexService, useValue: { build, loadCurrentBuild, listByKind, listFpsCatalog } },
        {
          provide: CodexBuildDiffService,
          useValue: {
            addedShipsMemo: none, patchHistoryMemo: none,
            patchFresh: () => Promise.resolve({ added: [], changed: [] }),
          },
        },
        { provide: UpcomingShipsService, useValue: { ensureLoaded: none, newIds: () => new Set(), concept: () => [] } },
        { provide: SupabaseClientProvider, useValue: {} },
        { provide: AuthService, useValue: { user: signal(null) } },
        { provide: AccountPrefsService, useValue: { prefs: signal(null) } },
        { provide: NewsService, useValue: {} },
      ],
    });
    const data = TestBed.inject(CodexLandingDataService);
    await Promise.all([data.rotationItems(), data.codexNews()]);
    // Ships, components and tools; armour and hand weapons.
    expect(listByKind).toHaveBeenCalledTimes(3);
    expect(listFpsCatalog).toHaveBeenCalledTimes(2);
  });
});
