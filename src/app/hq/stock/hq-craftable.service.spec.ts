import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BlueprintNamesService } from '../../codex/blueprint-name';
import { CodexService } from '../../codex/codex.service';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { HqInventoryService } from '../data/hq-inventory.service';
import { CRAFTABLE_MAX_PAGES, CRAFTABLE_PAGE, HqCraftableService, readAllPages } from './hq-craftable';

interface Call {
  select: string;
  inCol: string;
  inVals: string[];
  range: [number, number] | null;
}

/** A PostgREST stand-in: `answer(call)` gives the rows of one request (after `.range()`), or an error. */
function fakeClient(answer: (c: Call) => { data: unknown[] | null; error: unknown }) {
  const calls: Call[] = [];
  const from = () => {
    const c: Call = { select: '', inCol: '', inVals: [], range: null };
    const b = {
      select: (s: string) => ((c.select = s), b),
      eq: () => b,
      order: () => b,
      in: (col: string, vals: string[]) => ((c.inCol = col), (c.inVals = vals), b),
      range: (a: number, z: number) => ((c.range = [a, z]), b),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
        calls.push(c);
        return Promise.resolve(answer(c)).then(ok, ko);
      },
    };
    return b;
  };
  return { client: { from }, calls };
}

function setup(answer: (c: Call) => { data: unknown[] | null; error: unknown }) {
  const fake = fakeClient(answer);
  const namesOf = vi.fn(async (cls: readonly string[]) => new Map(cls.map((c) => [c.toLowerCase(), `Name of ${c}`])));
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseClientProvider, useValue: { client: fake.client } },
      { provide: CodexService, useValue: { loadCurrentBuild: async () => ({ id: 'b1' }) } },
      {
        provide: HqInventoryService,
        useValue: { loaded: signal(true), load: async () => undefined, items: signal([{ class_name: 'Iron', qty: 10, location: 'Area18' }]) },
      },
      { provide: BlueprintNamesService, useValue: { namesOf } },
    ],
  });
  return { svc: TestBed.inject(HqCraftableService), calls: fake.calls, namesOf };
}

describe('HqCraftableService.loadFromStock', () => {
  it('pages the ingredient rows past the 1000-row cap, so no craftable blueprint goes missing', async () => {
    // 2 300 blueprints take Iron: three pages of the candidate read (1000, 1000, 300).
    const all = Array.from({ length: 2300 }, (_, i) => `BP_${String(i).padStart(4, '0')}`);
    const { svc, calls } = setup((c) => {
      const [a, z] = c.range ?? [0, 999];
      if (c.inCol === 'ingredient_class_name') return { data: all.slice(a, z + 1).map((b) => ({ blueprint_class_name: b })), error: null };
      // Needs: one Iron row per asked blueprint.
      const rows = c.inVals.map((b) => ({ blueprint_class_name: b, ingredient_class_name: 'Iron', quantity: 1 }));
      return { data: rows.slice(a, z + 1), error: null };
    });
    await svc.loadFromStock();
    expect(svc.state()).toBe('ready');
    const candidate = calls.filter((c) => c.inCol === 'ingredient_class_name');
    expect(candidate.map((c) => c.range)).toEqual([[0, CRAFTABLE_PAGE - 1], [CRAFTABLE_PAGE, 2 * CRAFTABLE_PAGE - 1], [2 * CRAFTABLE_PAGE, 3 * CRAFTABLE_PAGE - 1]]);
    expect(svc.craftable().length).toBe(2300);
    expect(svc.craftable()[0].name).toBe('Name of BP_0000');
  });

  it('a query error is the error state (with a key for the retry), never an empty answer', async () => {
    const { svc } = setup(() => ({ data: null, error: { message: 'boom', code: '500' } }));
    await svc.loadFromStock();
    expect(svc.state()).toBe('error');
    expect(svc.error()).toMatch(/^errors\./);
    expect(svc.craftable()).toEqual([]);
  });

  it('the retry reads again and recovers', async () => {
    let fail = true;
    const { svc } = setup((c) => {
      if (fail) return { data: null, error: { message: 'boom' } };
      if (c.inCol === 'ingredient_class_name') return { data: [{ blueprint_class_name: 'BP_A' }], error: null };
      return { data: [{ blueprint_class_name: 'BP_A', ingredient_class_name: 'Iron', quantity: 2 }], error: null };
    });
    await svc.loadFromStock();
    expect(svc.state()).toBe('error');
    fail = false;
    await svc.loadFromStock();
    expect(svc.state()).toBe('ready');
    expect(svc.craftable().map((b) => b.name)).toEqual(['Name of BP_A']);
  });
});

describe('readAllPages', () => {
  it('stops at the first short page', async () => {
    const q = vi.fn(async (a: number) => ({ data: a === 0 ? new Array(CRAFTABLE_PAGE).fill({}) : [{}], error: null }));
    expect((await readAllPages(q)).length).toBe(CRAFTABLE_PAGE + 1);
    expect(q).toHaveBeenCalledTimes(2);
  });

  it('throws when the guard is hit instead of answering a cut list', async () => {
    const q = vi.fn(async () => ({ data: new Array(CRAFTABLE_PAGE).fill({}), error: null }));
    await expect(readAllPages(q)).rejects.toThrow(/page guard/);
    expect(q).toHaveBeenCalledTimes(CRAFTABLE_MAX_PAGES);
  });
});
