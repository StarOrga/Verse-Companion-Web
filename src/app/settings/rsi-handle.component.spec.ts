import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { ProfileService } from '../auth/profile.service';
import { AnalyticsService } from '../core/analytics.service';
import { FakeCall, FakeResult, fakeSupabase } from '../testing/fake-supabase';
import { RsiHandleComponent } from './rsi-handle.component';

describe('RsiHandleComponent', () => {
  let read: FakeResult;
  let write: FakeResult;
  let track: ReturnType<typeof vi.fn>;
  const user = signal<{ id: string } | null>(null);
  let fake: ReturnType<typeof fakeSupabase>;
  const isWrite = (c: FakeCall) => c.chain.some(([m]) => m === 'update');
  const writes = () => fake.calls.filter(isWrite).map((c) => c.chain);

  async function setup() {
    track = vi.fn();
    fake = fakeSupabase({ answer: (c) => (isWrite(c) ? write : read) });
    TestBed.configureTestingModule({
      imports: [RsiHandleComponent],
      providers: [
        provideTranslateService(),
        fake.provider,
        { provide: AuthService, useValue: { user } },
        { provide: AnalyticsService, useValue: { track } },
      ],
    });
    const fixture = TestBed.createComponent(RsiHandleComponent);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const submit = async (text: string) => {
      const input = el.querySelector('input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await settle();
    };
    await settle();
    return { el, settle, submit };
  }

  beforeEach(() => {
    user.set({ id: 'u1' });
    vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
    read = { data: { username: 'nomad', rsi_handle: 'Nomad-1' } };
    write = { data: { id: 'u1' } };
  });

  it('shows the saved handle and stores a new one on the own row only', async () => {
    const { el, submit } = await setup();
    expect(el.querySelector('input')!.value).toBe('Nomad-1');
    expect(el.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
    await submit('  Nomad_2 ');
    expect(writes()).toEqual([[['update', [{ rsi_handle: 'Nomad_2' }]], ['eq', ['id', 'u1']], ['select', ['id']], ['maybeSingle', []]]]);
    expect(el.querySelector('.flash.success')?.textContent).toContain('settings.rsiHandle.saved');
    expect(TestBed.inject(ProfileService).rsiHandle()).toBe('Nomad_2');
    // The value is personal data: the event carries none.
    expect(track.mock.calls).toEqual([['settings:rsi_handle_update']]);
  });

  it('clears it with an empty field', async () => {
    const { el, submit } = await setup();
    await submit('');
    expect(writes()[0][0]).toEqual(['update', [{ rsi_handle: null }]]);
    expect(el.querySelector('.flash.success')?.textContent).toContain('settings.rsiHandle.removed');
  });

  it('refuses what RSI does not allow without a request', async () => {
    const { el, submit } = await setup();
    for (const bad of ['ab', 'with space', 'ümlaut', 'a'.repeat(61), 'x@example.com']) {
      await submit(bad);
      expect(el.querySelector('.flash.error')?.textContent, bad).toContain('settings.rsiHandle.errInvalid');
    }
    expect(writes()).toEqual([]);
  });

  it('keeps the text and says so when the save fails or changes no row', async () => {
    const { el, submit } = await setup();
    for (const failed of [{ data: null, error: { message: 'x', code: '42501' } }, { data: null }] as FakeResult[]) {
      write = failed;
      await submit('Nomad_2');
      expect(el.querySelector('.flash.error')?.textContent).toMatch(/errors\./);
      expect(el.querySelector('input')!.value).toBe('Nomad_2');
      expect(TestBed.inject(ProfileService).rsiHandle()).toBe('Nomad-1');
    }
  });

  it('never saves what was typed for one account to the next one', async () => {
    const { el, settle } = await setup();
    const input = () => el.querySelector('input')!;
    input().value = 'Typed_by_A';
    input().dispatchEvent(new Event('input'));
    read = { data: { username: 'other', rsi_handle: 'Handle-B' } };
    user.set({ id: 'u2' });
    await settle();
    expect(input().value).toBe('Handle-B');
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(writes()).toEqual([]);
  });

  it('follows the saved handle again after a save', async () => {
    const { el, settle, submit } = await setup();
    await submit('Nomad_2');
    read = { data: { username: 'nomad', rsi_handle: 'Elsewhere' } }; // changed in another browser
    await TestBed.inject(ProfileService).refresh();
    await settle();
    expect(el.querySelector('input')!.value).toBe('Elsewhere');
  });

  it('offers a retry instead of an empty field when the read fails', async () => {
    read = { data: null, error: { message: 'x', code: '500' } } as FakeResult;
    const { el, settle } = await setup();
    expect(el.querySelector('input')).toBeNull();
    expect(el.querySelector('.flash.error')?.textContent).toContain('settings.rsiHandle.errLoad');
    read = { data: { username: 'nomad', rsi_handle: 'Nomad-1' } };
    el.querySelector<HTMLButtonElement>('button')!.click();
    await settle();
    expect(el.querySelector('input')!.value).toBe('Nomad-1');
  });
});
