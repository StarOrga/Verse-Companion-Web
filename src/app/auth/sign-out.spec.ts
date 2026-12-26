import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { createClient } from '@supabase/supabase-js';
import { AnalyticsService } from '../core/analytics.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { AuthService } from './auth.service';

const STORAGE_KEY = 'sc.test.sign-out';

/** The real Supabase client on a server that never answers well: signing out must still work on this device. */
describe('AuthService.signOut against a failing server', () => {
  let scopes: string[];

  function setup(answer: () => Promise<Response>): AuthService {
    scopes = [];
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        access_token: `x.${btoa(JSON.stringify({ sub: 'u1', exp: 4_102_444_800 }))}.x`,
        refresh_token: 'r1',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: 4_102_444_800,
        user: { id: 'u1', email: 'pilot@example.com' },
      }),
    );
    const client = createClient('http://supabase.test', 'key', {
      auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storageKey: STORAGE_KEY },
      global: {
        fetch: (input) => {
          scopes.push(new URL(String(input)).searchParams.get('scope') ?? '');
          return answer();
        },
      },
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SupabaseClientProvider, useValue: { realClient: client, client } },
        { provide: AnalyticsService, useValue: { track: () => undefined } },
      ],
    });
    const auth = TestBed.inject(AuthService);
    auth.init();
    return auth;
  }

  beforeEach(() => vi.spyOn(console, 'warn').mockReturnValue(undefined as never));
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem(STORAGE_KEY);
  });

  const failures: [string, () => Promise<Response>][] = [
    ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 500', () => Promise.resolve(new Response('{"msg":"down"}', { status: 500 }))],
  ];
  for (const [name, answer] of failures) {
    it(`ends the session on this device: ${name}`, async () => {
      const auth = setup(answer);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await auth.whenReady();
      expect(auth.isAuthenticated()).toBe(true);

      await auth.signOut();

      expect(scopes).toEqual(['global', 'local']);
      expect(auth.isAuthenticated()).toBe(false);
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(navigate).toHaveBeenCalledWith(['/login']);
    });
  }

  it('asks once when the server answers', async () => {
    const auth = setup(() => Promise.resolve(new Response(null, { status: 204 })));
    await auth.whenReady();
    await auth.signOut(false);
    expect(scopes).toEqual(['global']);
    expect(auth.isAuthenticated()).toBe(false);
  });
});
