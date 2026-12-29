import { TestBed } from '@angular/core/testing';
import { chainArgs, fakeSupabase, FakeCall } from '../testing/fake-supabase';
import { CodexService } from './codex.service';

/** blueprintsUsingIngredient: a common ore sits in more blueprints than one request line or one answer holds. */
describe('CodexService.blueprintsUsingIngredient', () => {
  function setup(names: string[], failBlueprints = false) {
    const fake = fakeSupabase({
      answer: (c: FakeCall) => {
        if (c.target === 'codex_blueprint_ingredients') {
          const [from, to] = chainArgs(c, 'range') as [number, number];
          return { data: names.map((n) => ({ blueprint_class_name: n })).slice(from, to + 1) };
        }
        if (failBlueprints) return { error: { message: 'boom' } };
        const asked = chainArgs(c, 'in')![1] as string[];
        return { data: asked.map((n) => ({ class_name: n, name_localized: n === 'bp_0000' ? null : 'Name ' + n, tier: 1, craft_time_seconds: 5 })) };
      },
    });
    TestBed.configureTestingModule({ providers: [fake.provider] });
    const svc = TestBed.inject(CodexService);
    vi.spyOn(svc, 'loadCurrentBuild').mockResolvedValue({ id: 'b1' } as never);
    return { svc, calls: fake.calls };
  }
  const list = (n: number) => Array.from({ length: n }, (_, i) => 'bp_' + String(i).padStart(4, '0'));

  it('returns all of them, asked for in chunks, by name with unnamed ones last', async () => {
    const { svc, calls } = setup(list(1100));
    const refs = await svc.blueprintsUsingIngredient('iron');
    expect(refs.length).toBe(1100);
    expect(refs[0].classNameSlug).toBe('bp_0001');
    expect(refs.at(-1)!.classNameSlug).toBe('bp_0000');
    const sizes = calls.filter((c) => c.target === 'codex_blueprints').map((c) => (chainArgs(c, 'in')![1] as string[]).length);
    expect(Math.max(...sizes)).toBe(150);
  });

  it('answers with nothing, not with a part, when a chunk fails', async () => {
    const { svc } = setup(list(3), true);
    expect(await svc.blueprintsUsingIngredient('iron')).toEqual([]);
  });
});
