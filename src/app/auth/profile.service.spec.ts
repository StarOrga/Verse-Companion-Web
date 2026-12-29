import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeResult, fakeSupabase } from '../testing/fake-supabase';
import { AuthService } from './auth.service';
import { ProfileService } from './profile.service';

describe('ProfileService', () => {
  it('keeps the name when a later read fails (the token refresh reads again)', async () => {
    vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
    const user = signal<{ id: string } | null>({ id: 'u1' });
    let answer: FakeResult = { data: { username: 'nomad' } };
    TestBed.configureTestingModule({
      providers: [fakeSupabase({ answer: () => answer }).provider, { provide: AuthService, useValue: { user } }],
    });
    const svc = TestBed.inject(ProfileService);
    const settle = async () => {
      TestBed.tick();
      await new Promise((r) => setTimeout(r));
    };
    await settle();
    expect(svc.username()).toBe('nomad');

    answer = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } } as FakeResult;
    user.set({ id: 'u1' });
    await settle();
    expect(svc.username()).toBe('nomad');
    expect(svc.loaded()).toBe(true);
  });

  it('does not give the next account a name saved for the one before', async () => {
    const user = signal<{ id: string } | null>({ id: 'u1' });
    TestBed.configureTestingModule({
      providers: [fakeSupabase({ answer: () => ({ data: null }) }).provider, { provide: AuthService, useValue: { user } }],
    });
    const svc = TestBed.inject(ProfileService);
    const saved = svc.setUsername('typed_by_a');
    user.set({ id: 'u2' });
    await saved;
    expect(svc.username()).toBeNull();
  });
});
