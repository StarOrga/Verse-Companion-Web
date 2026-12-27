import { TestBed } from '@angular/core/testing';
import { CodexService } from '../../codex/codex.service';
import { chainArgs, fakeSupabase } from '../../testing/fake-supabase';
import { BlueprintLinkService, blueprintsOf, type BlueprintIndex } from './blueprint-link';

describe('blueprintsOf', () => {
  const index: BlueprintIndex = new Map([['iron', new Set(['bp_a', 'bp_b'])]]);

  it('lists every blueprint that uses or produces the item', () => {
    expect(blueprintsOf('iron', index)).toEqual(['bp_a', 'bp_b']);
  });

  it('is empty (unknown) for an unlinked, empty or missing class name', () => {
    expect(blueprintsOf('gold', index)).toEqual([]);
    expect(blueprintsOf('', index)).toEqual([]);
    expect(blueprintsOf(null, index)).toEqual([]);
    expect(blueprintsOf(undefined, index)).toEqual([]);
  });
});

describe('BlueprintLinkService', () => {
  it('links every blueprint of an ore when the answer passes 1 000 rows', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({ blueprint_class_name: 'bp_' + i, ingredient_class_name: 'iron' }));
    const fake = fakeSupabase({
      answer: (c) => {
        if (c.target !== 'codex_blueprint_ingredients') return { data: [] };
        const [from, to] = chainArgs(c, 'range') as [number, number];
        return { data: rows.slice(from, to + 1) };
      },
    });
    TestBed.configureTestingModule({
      providers: [fake.provider, { provide: CodexService, useValue: { loadCurrentBuild: async () => ({ id: 'b1' }) } }],
    });
    const svc = TestBed.inject(BlueprintLinkService);
    await svc.load(['iron']);
    expect(svc.blueprintsOf('iron').length).toBe(1200);
  });
});
