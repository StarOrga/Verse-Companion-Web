import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { FpsListComponent } from './fps-list.component';
import { ArmorRatingRow, CodexListRow, CodexService } from './codex.service';
import { HangarService } from '../hangar/hangar.service';
import { RoleService } from '../auth/role.service';
import type { ItemRankRecord } from './codex-item-rank';

const BASE: CodexListRow = {
  classNameSlug: '',
  nameLocalized: '',
  manufacturerCode: 'BEHR',
  size: 1,
  grade: 'A',
  role: null,
  crewSize: null,
  weaponClass: 'FPS',
  componentKind: null,
  subType: 'Medium',
  attachType: null,
  speed: null,
  isVariant: false,
  payload: {},
  blueprintCategory: null,
  blueprintTier: null,
  craftTimeSec: null,
};

const gun = (cls: string, name: string): CodexListRow => ({ ...BASE, classNameSlug: cls, nameLocalized: name });
const suit = (cls: string, name: string): CodexListRow => ({
  ...BASE, classNameSlug: cls, nameLocalized: name, weaponClass: null, subType: 'Light', attachType: 'Char_Armor_Torso',
});
const cohort = (cls: string, alpha: number | null, fireRate: number | null): ItemRankRecord => ({
  className: cls, name: cls, size: 1, kind: 'weapon', subType: 'Medium',
  metrics: { ...(alpha !== null ? { alpha } : {}), ...(fireRate !== null ? { fireRate, ...(alpha !== null ? { dps: (alpha * fireRate) / 60 } : {}) } : {}) },
});
const rating = (cls: string, mass: number | null): ArmorRatingRow => ({
  className: cls, slot: 'core', itemType: null,
  values: { damageReduction: null, tempMin: null, tempMax: null, radCapacity: null, radRate: null, gForce: null, mass, carryMicroScu: null },
  pct: {} as ArmorRatingRow['pct'],
} as ArmorRatingRow);

const GUNS = [gun('a_rifle', 'Alpha Rifle'), gun('b_pistol', 'Beta Pistol'), gun('c_unknown', 'Gamma Unknown')];
const COHORT = [cohort('a_rifle', 40, 600), cohort('b_pistol', 20, 300)];
const SUITS = [suit('heavy_core', 'Heavy Core'), suit('light_core', 'Light Core'), suit('no_mass', 'No Mass Core')];
const RATINGS = [rating('heavy_core', 18), rating('light_core', 6), rating('no_mass', null)];

describe('FpsListComponent (value ranges, r9-d-filters)', () => {
  async function browse(query: Record<string, string>, opts: { ratingFails?: boolean } = {}) {
    await TestBed.configureTestingModule({
      imports: [FpsListComponent],
      providers: [
        provideRouter([]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        {
          provide: CodexService,
          useValue: {
            build: signal({ id: 'b1', entityCounts: {} }),
            stale: signal(false),
            latestLivePatch: signal(null),
            buildLoading: signal(false),
            buildRefresh: signal(0),
            liveMovedNotice: signal<string | null>(null),
            buildError: signal(null),
            compareKeys: signal<string[]>([]).asReadonly(),
            compareCount: signal(0),
            compareRejectedKind: signal(null),
            loadCurrentBuild: async () => null,
            listFpsCatalog: async (category: string) => (category === 'weapon' ? GUNS : SUITS),
            getItemRankCohort: async () => COHORT,
            armorRating: async (names: readonly string[]) =>
              opts.ratingFails ? { failed: true, error: new Error('down') } : { rows: RATINGS.filter((r) => names.includes(r.className)) },
            isPinned: () => false,
            previewUrl: () => null,
            viewingPastPatch: signal(false),
            selectBuild: () => true,
          } as unknown as Partial<CodexService>,
        },
        { provide: HangarService, useValue: { getRoleLoadout: async () => null } as Partial<HangarService> },
        { provide: RoleService, useValue: { isCollaborator: signal(false) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FpsListComponent);
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
      }
      fixture.detectChanges();
    };
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    const names = () => Array.from(el.querySelectorAll('a.card .name')).map((n) => n.textContent!.trim());
    const rangeKeys = () => Array.from(el.querySelectorAll('.facet.range')).map((n) => n.getAttribute('data-range'));
    const url = () => TestBed.inject(Location).path();
    return { fixture, el, cmp: fixture.componentInstance, names, rangeKeys, url, settle };
  }

  it('shows only the weapon ranges the data has, next to the select filters', async () => {
    const { rangeKeys, el } = await browse({ cat: 'weapon' });
    expect(rangeKeys()).toEqual(['dmg', 'dps', 'rof']);
    // Same bar as the select facets (so the phone fold covers them too).
    expect(el.querySelector('#fps-facets .facet.range')).not.toBeNull();
  });

  it('shows only the armour ranges the data has (mass here, nothing without data)', async () => {
    const { rangeKeys } = await browse({ cat: 'armor' });
    expect(rangeKeys()).toEqual(['mass']);
  });

  it('filters "damage at least" from a typed field and writes it into the link', async () => {
    const { cmp, names, url, settle } = await browse({ cat: 'weapon' });
    expect(names()).toEqual(['Alpha Rifle', 'Beta Pistol', 'Gamma Unknown']);
    cmp.setRangeText('dmg', 'min', '30');
    await settle();
    // Inclusive bound, and the gun without a damage value does not pass.
    expect(names()).toEqual(['Alpha Rifle']);
    expect(url()).toContain('dmgMin=30');
    expect(cmp.activeFilterCount()).toBe(1);
  });

  it('restores "mass at most" from a link (reload, back, share) and filters armour by it', async () => {
    const { names, cmp } = await browse({ cat: 'armor', massMax: '6' });
    expect(cmp.rangeText('mass', 'max')).toBe('6');
    expect(names()).toEqual(['Light Core']);
  });

  it('ignores invalid link values without an error', async () => {
    const { names, url } = await browse({ cat: 'weapon', dmgMin: 'lots', dpsMin: '-5', rofMin: '900', rofMax: '100' });
    expect(names()).toEqual(['Alpha Rifle', 'Beta Pistol', 'Gamma Unknown']);
    expect(url()).not.toContain('dmgMin');
    expect(url()).not.toContain('rofMin');
  });

  it('keeps an inverted pair of a link in its fields with the warning frame and filters nothing, like a typed one', async () => {
    const { names, cmp, el } = await browse({ cat: 'weapon', rofMin: '900', rofMax: '100' });
    expect(cmp.rangeText('rof', 'min')).toBe('900');
    expect(cmp.rangeText('rof', 'max')).toBe('100');
    expect(el.querySelector('[data-range="rof"] .range-fields')!.classList.contains('bad')).toBe(true);
    expect(names()).toEqual(['Alpha Rifle', 'Beta Pistol', 'Gamma Unknown']);
  });

  it('clears one range, and "reset" clears them all', async () => {
    const { cmp, names, url, settle } = await browse({ cat: 'weapon', dmgMin: '30', rofMax: '400' });
    // dmg >= 30 and rof <= 400 → nobody: the existing empty state.
    expect(names()).toEqual([]);
    cmp.clearRange('rof');
    await settle();
    expect(names()).toEqual(['Alpha Rifle']);
    expect(url()).not.toContain('rofMax');
    cmp.resetFilters();
    await settle();
    expect(names().length).toBe(3);
    expect(url()).not.toContain('dmgMin');
    expect(cmp.hasActiveFilters()).toBe(false);
  });

  it('shows the list\'s empty state with its reset when no row passes', async () => {
    const { el } = await browse({ cat: 'weapon', dmgMin: '1000' });
    expect(el.querySelector('.sc-card.empty')).not.toBeNull();
    expect(el.querySelector('.sc-card.empty .reset-all')).not.toBeNull();
  });

  it('a category switch drops the other category\'s ranges', async () => {
    const { cmp, url, settle } = await browse({ cat: 'weapon', dmgMin: '30' });
    cmp.setCategory('armor');
    await settle();
    expect(url()).not.toContain('dmgMin');
    expect(cmp.rangeText('dmg', 'min')).toBe('');
  });

  it('hides the ranges and keeps the list when the values fail to load', async () => {
    const { names, rangeKeys } = await browse({ cat: 'armor', massMax: '6' }, { ratingFails: true });
    expect(rangeKeys()).toEqual([]);
    expect(names().length).toBe(3);
  });
});
