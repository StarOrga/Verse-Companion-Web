import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { BlueprintNamesService, blueprintDisplayName, blueprintLang } from './blueprint-name';
import { CodexService, ResolvedEntity } from './codex.service';
import type { LocalizedText } from './codex.types';

/** A localized name as the catalogue stores it (the raw key is not read by the name logic). */
const t = (en: string, de: string): LocalizedText => ({ en, de, key: '' });

const entity = (className: string, name: LocalizedText | null, nameLocalized: string | null = null): ResolvedEntity => ({
  kind: 'weapon',
  className,
  name,
  nameLocalized,
  manufacturerCode: null,
  size: null,
  grade: null,
});

describe('blueprintDisplayName (the blueprint page name, shared)', () => {
  it('names a blueprint after what it crafts, in the reader language, when it has no name of its own', () => {
    const output = entity('AMRS_ScatterGun_S3', t('PyroBurst Scattergun', 'PyroBurst-Schrotflinte'));
    expect(blueprintDisplayName({ className: 'BP_CRAFT_AMRS_ScatterGun_S3', output }, 'de')).toBe('PyroBurst-Schrotflinte');
    expect(blueprintDisplayName({ className: 'BP_CRAFT_AMRS_ScatterGun_S3', output }, 'en')).toBe('PyroBurst Scattergun');
  });

  it('prefers the payload name, then name_localized, over the output', () => {
    const output = entity('X', t('Out', 'Out'));
    expect(blueprintDisplayName({ className: 'BP_CRAFT_X', payloadName: t('Own', 'Eigen'), nameLocalized: 'Loc', output }, 'de')).toBe('Eigen');
    expect(blueprintDisplayName({ className: 'BP_CRAFT_X', nameLocalized: 'Loc', output }, 'de')).toBe('Loc');
  });

  it('falls back to the class name without BP_CRAFT_ when nothing resolves, like the page', () => {
    expect(blueprintDisplayName({ className: 'BP_CRAFT_APAR_MassDriver_S2', output: null }, 'de')).toBe('APAR Mass Driver S2');
    expect(blueprintDisplayName({ className: 'BP_CRAFT_X', payloadName: t('@key', ''), output: entity('X', null, '@loc') }, 'en')).toBe('X');
  });

  it('reads the reader language as de or en', () => {
    expect(blueprintLang('de')).toBe('de');
    expect(blueprintLang('fr')).toBe('en');
    expect(blueprintLang(null)).toBe('en');
  });
});

describe('BlueprintNamesService.namesOf', () => {
  function setup(rows: Record<string, unknown>[], resolved: Map<string, ResolvedEntity>) {
    const inCalls: string[][] = [];
    const from = () => {
      const b = {
        select: () => b,
        eq: () => b,
        in: (_c: string, v: string[]) => (inCalls.push(v), b),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows.filter((r) => inCalls.at(-1)!.includes(r['class_name'] as string)), error: null }).then(ok),
      };
      return b;
    };
    const resolveEntities = vi.fn(async (names: string[]) => new Map([...resolved].filter(([k]) => names.includes(k))));
    const loadCurrentBuild = vi.fn(async () => ({ id: 'b1' }) as unknown);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: { client: { from } } },
        { provide: CodexService, useValue: { resolveEntities, loadCurrentBuild } },
        { provide: TranslateService, useValue: { getCurrentLang: () => 'de' } },
      ],
    });
    return { svc: TestBed.inject(BlueprintNamesService), inCalls, resolveEntities, loadCurrentBuild };
  }

  it('names every blueprint as its page does, batching the blueprint rows and the output lookups', async () => {
    const many = Array.from({ length: 150 }, (_, i) => `BP_CRAFT_Gun_${i}`);
    const rows: { class_name: string; name_localized: string | null; output_class_name: string; name: null }[] = many.map((c, i) => ({
      class_name: c,
      name_localized: null,
      output_class_name: `Gun_${i}`,
      name: null,
    }));
    rows.push({ class_name: 'BP_CRAFT_Own', name_localized: 'Eigener Name', output_class_name: 'Own_Out', name: null });
    const resolved = new Map(many.map((_, i) => [`Gun_${i}`, entity(`Gun_${i}`, t(`Gun ${i}`, `Waffe ${i}`))]));
    const { svc, inCalls, resolveEntities } = setup(rows, resolved);
    const out = await svc.namesOf([...many, 'BP_CRAFT_Own', 'BP_CRAFT_Missing_Thing'], 'b1');
    expect(inCalls.length).toBe(2); // 152 class names in chunks of 100
    expect(resolveEntities).toHaveBeenCalledTimes(2); // 150 outputs in chunks of 100; the named one is not looked up
    expect(out.get('bp_craft_gun_7')).toBe('Waffe 7');
    expect(out.get('bp_craft_own')).toBe('Eigener Name');
    expect(out.get('bp_craft_missing_thing')).toBe('Missing Thing');
  });

  it('names whose output cannot be read fall back to the class name, the others stay', async () => {
    const row = (c: string, own: string | null) => ({ class_name: c, name_localized: own, output_class_name: `${c}_Out`, name: null });
    const { svc, resolveEntities } = setup([row('BP_CRAFT_Own', 'Eigener Name'), row('BP_CRAFT_Some_Gun', null)], new Map());
    resolveEntities.mockRejectedValue(new Error('timeout'));
    const out = await svc.namesOf(['BP_CRAFT_Own', 'BP_CRAFT_Some_Gun'], 'b1');
    expect(out.get('bp_craft_own')).toBe('Eigener Name');
    expect(out.get('bp_craft_some_gun')).toBe('Some Gun');
  });

  it('request + nameOf: the readable class name first, then the crafted item, one read per blueprint, a failed read again', async () => {
    const cls = 'BP_CRAFT_KLWE_LaserRepeater_S3';
    const out = 'KLWE_LaserRepeater_S3';
    const { svc, inCalls, loadCurrentBuild } = setup(
      [{ class_name: cls, name_localized: null, output_class_name: out, name: null }],
      new Map([[out, entity(out, t('CF-337 Panther Repeater', 'CF-337-Panther-Repeater'))]]),
    );
    expect(svc.nameOf(cls)).not.toMatch(/^BP/);
    loadCurrentBuild.mockResolvedValueOnce(null);
    await svc.request([cls]);
    expect(inCalls.length).toBe(0);
    await svc.request([cls, cls.toLowerCase()]);
    await svc.request([cls]);
    expect(inCalls.length).toBe(1);
    expect(svc.nameOf(cls)).toBe('CF-337-Panther-Repeater');
  });
});
