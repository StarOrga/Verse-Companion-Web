import { TestBed } from '@angular/core/testing';
import { FakeResult, fakeSupabase } from '../testing/fake-supabase';
import { P4kService, detectChannel, detectVersion } from './p4k.service';

describe('p4k filename heuristics', () => {
  it('detects live channel', () => {
    expect(detectChannel('StarCitizen_LIVE_Data.p4k')).toBe('live');
    expect(detectChannel('sc.live.slice.zip')).toBe('live');
  });

  it('detects ptu / eptu / tech-preview', () => {
    expect(detectChannel('PTU_Data.p4k')).toBe('ptu');
    expect(detectChannel('eptu-4.0.slice.zip')).toBe('eptu');
    expect(detectChannel('Tech-Preview_Data.p4k')).toBe('tech-preview');
  });

  it('returns unknown for opaque names', () => {
    expect(detectChannel('random-file.bin')).toBe('unknown');
    expect(detectChannel('Data.p4k')).toBe('unknown');
  });

  it('extracts semver-ish version tokens with optional suffix', () => {
    // Regex intentionally captures channel-suffix to preserve context (live/ptu/eptu hint).
    expect(detectVersion('StarCitizen-3.24.1-LIVE.p4k')).toBe('3.24.1-LIVE');
    expect(detectVersion('sc_4.0_eptu.zip')).toBe('4.0_eptu');
    expect(detectVersion('plain-3.24.zip')).toBe('3.24');
    expect(detectVersion('no_version_here.bin')).toBeNull();
  });
});

describe('P4kService', () => {
  function setup(answer: (target: string) => FakeResult) {
    const fake = fakeSupabase({ answer: (call) => answer(call.target) });
    TestBed.configureTestingModule({ providers: [fake.provider] });
    return { svc: TestBed.inject(P4kService), calls: fake.calls };
  }
  afterEach(() => TestBed.resetTestingModule());

  it('a refused state change stops the rest and stays readable after the reload', async () => {
    const { svc, calls } = setup((t) => (t === 'set_bundle_disabled' ? { error: { message: 'boom' } } : { data: [] }));
    await svc.applyStates([{ id: 'a', disabled: true, reason: null }, { id: 'b', disabled: false, reason: null }]);
    expect(calls.map((c) => c.target)).toEqual(['set_bundle_disabled', 'list_p4k_bundles_for_collaborator']);
    expect(svc.errorMsg()).toMatch(/^errors\./);
    await svc.listBundles();
    expect(svc.errorMsg()).toBeNull();
  });

  it('a late answer of an earlier toggle does not replace the newer list', async () => {
    const { svc } = setup(() => ({ data: [] }));
    const answers: ((v: { data: unknown; error: null }) => void)[] = [];
    vi.spyOn((svc as unknown as { sb: { client: { rpc: () => unknown } } }).sb.client, 'rpc').mockImplementation(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    svc.toggleDisabled();
    svc.toggleDisabled();
    answers[1]({ data: [{ id: 'new' }], error: null });
    answers[0]({ data: [{ id: 'old' }], error: null });
    await new Promise((r) => setTimeout(r));
    expect(svc.bundles().map((b) => b.id)).toEqual(['new']);
    expect(svc.busy()).toBe(false);
  });
});
