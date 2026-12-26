import { TestBed } from '@angular/core/testing';
import { SupabaseClientProvider } from '../core/supabase.client';
import { CodexService } from './codex.service';
import { cohortCacheKey } from './codex-rank';
import { parseRankParts, RANK_AMMO_KEYS, RANK_PART_KEYS } from './codex-rank-parts';
import { defaultRankSheet, isPassiveShieldPort, stockOccupants } from './codex-stock-sheet';
import { WEB_AMMO, WEB_LOADOUT, WEB_PARTS, WEB_SHIP, webAmmo, webPayloads } from './testing/web-nomad.fixture';

const BUILD = { id: 'build-stock-sheet-spec', channel: 'LIVE', patchVersion: '4.10.3', schemaVersion: 6 };

describe('stockOccupants', () => {
  it('counts the guns two levels below the hull, in the section of their mount', () => {
    const guns = stockOccupants(WEB_LOADOUT, webPayloads(), webAmmo()).filter((o) => o.kind === 'weapon');
    expect(guns.length).toBe(3);
    expect(guns.every((g) => g.ammoPayload === WEB_AMMO['GUN_AMMO'])).toBe(true);
  });

  it('marks a shield bay the hull hides from the pilot', () => {
    const ports = [{ portName: 'bay', flags: ['$invisible'] }];
    expect(isPassiveShieldPort(ports, 'shields', 'bay')).toBe(true);
    expect(isPassiveShieldPort(ports, 'coolers', 'bay')).toBe(false);
    expect(isPassiveShieldPort(ports, 'shields', 'other')).toBe(false);
  });
});

describe('ranking cohort under the default power deal', () => {
  const key = cohortCacheKey(BUILD.id, 'all');
  beforeEach(() => localStorage.removeItem(key));
  afterEach(() => localStorage.removeItem(key));

  it('scores a three-shield ship with two regenerating generators and every gun', async () => {
    TestBed.configureTestingModule({ providers: [CodexService, { provide: SupabaseClientProvider, useValue: { client: {} } }] });
    const svc = TestBed.inject(CodexService);
    vi.spyOn(svc, 'loadCurrentBuild').mockResolvedValue(BUILD as never);
    vi.spyOn(svc as unknown as { allShipRows: () => Promise<unknown[]> }, 'allShipRows').mockResolvedValue([
      { classNameSlug: 'CNOU_Nomad', nameLocalized: 'Nomad', role: null, payload: WEB_SHIP },
    ]);
    vi.spyOn(svc, 'getEntityPayloads').mockImplementation(async (names) => webPayloads(names));
    vi.spyOn(svc, 'getAmmoPayloads').mockImplementation(async (names) => webAmmo(names));
    const [row] = await svc.getRankCohort();
    expect(row.sheet.shieldHp).toBe(6480);
    expect(row.sheet.shieldRegen).toBeLessThanOrEqual(820);
    expect(row.sheet.alpha).toBe(60);
  });

  // A spread or a look at the radar struct makes the cohort decline the 1-request
  // file and read every part from the database (26.5 MB).
  it('scores from guarded rank-parts slices without reaching anything they cut', () => {
    const CUT = '\u0000';
    const KEEP = ['itemresourcecomponentparams', 'physics', 'shield', 'quantum', 'armor', 'missile'];
    const slice = (p: Record<string, unknown>) =>
      Object.fromEntries(
        RANK_PART_KEYS.filter((k) => k in p).map((k) => [
          k,
          k === 'stats'
            ? Object.fromEntries(Object.entries(p[k] as object).map(([s, v]) => [s, KEEP.some((h) => s.toLowerCase().includes(h)) ? v : CUT]))
            : p[k],
        ]),
      );
    const file = parseRankParts({
      v: 1,
      kind: 'rank-parts',
      payloadKeys: [...RANK_PART_KEYS],
      ammoKeys: [...RANK_AMMO_KEYS],
      absent: [],
      rows: Object.entries(WEB_PARTS).map(([cn, part]) => [cn, part.kind, slice(part.payload)]),
      ammo: [['GUN_AMMO', { impactDamage: { energy: 20 } }]],
    })!;
    // A weak reactor too: guns without power take the offline copy.
    for (const segments of [14, 1]) {
      const weak = structuredClone(WEB_PARTS['REACTOR']);
      (weak.payload['stats'] as Record<string, Record<string, number>>)['ItemResourceComponentParams']['online.power.generateSegments'] = segments;
      const swap = (m: ReadonlyMap<string, { kind: never; payload: unknown }>) => new Map([...m, ['REACTOR', weak as never]]);
      const fromFile = defaultRankSheet(stockOccupants(WEB_LOADOUT, swap(file.entities as never), file.ammo), WEB_SHIP as never, 6);
      const full = defaultRankSheet(stockOccupants(WEB_LOADOUT, swap(webPayloads() as never), webAmmo()), WEB_SHIP as never, 6);
      expect(fromFile).toEqual(full);
    }
    expect(file.cutReads()).toBe(0);
  });
});

describe('build-scoped part reads', () => {
  it('asks for the given build, never the current one', async () => {
    const builds: unknown[] = [];
    const query = {
      select: () => query,
      eq: (_col: string, id: unknown) => (builds.push(id), query),
      in: async () => ({ data: [], error: null }),
    };
    TestBed.configureTestingModule({
      providers: [CodexService, { provide: SupabaseClientProvider, useValue: { client: { from: () => query } } }],
    });
    const svc = TestBed.inject(CodexService);
    const current = vi.spyOn(svc, 'loadCurrentBuild').mockResolvedValue(BUILD as never);
    await svc.getEntityPayloads(['WEB'], undefined, 'older');
    await svc.getAmmoPayloads(['GUN_AMMO'], undefined, 'older');
    expect(new Set(builds)).toEqual(new Set(['older']));
    expect(current).not.toHaveBeenCalled();
  });
});
