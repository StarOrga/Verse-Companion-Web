import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { FeedbackDraftService, isMissingColumnError } from './feedback-draft.service';
import { draftScopes } from './feedback-draft.types';

const UID = 'user-1';
const PIN = draftScopes.userPin('3f2a1b0c-0000-4000-8000-00000000abcd');
const SPOT = { selector: '#target', label: 'Loadout', rect: { x: 1, y: 2, w: 3, h: 4 }, viewport: { w: 1280, h: 800 } };

/** PostgREST stand-in for the pin columns (route, spot) of `feedback_drafts`. */
class FakeSupabase {
  rows: Record<string, unknown>[] = [];
  selects: string[] = [];
  upserts: Record<string, unknown>[] = [];
  /** Simulate a database without the pin migration. */
  legacy = false;

  readonly client = {
    from: () => ({
      select: (cols: string) => {
        this.selects.push(cols);
        if (this.legacy && cols.includes('route')) {
          return Promise.resolve({ data: null, error: { code: '42703', message: 'column feedback_drafts.route does not exist' } });
        }
        return Promise.resolve({ data: this.rows, error: null });
      },
      upsert: (row: Record<string, unknown>) => {
        this.upserts.push(row);
        return Promise.resolve({ error: null });
      },
      delete: () => {
        const b = { eq: () => b, then: (r: (v: unknown) => void) => r({ error: null }) };
        return b;
      },
    }),
    storage: { from: () => ({ remove: () => Promise.resolve({ error: null }) }) },
  };
}

describe('FeedbackDraftService pin drafts (A7)', () => {
  let fake: FakeSupabase;
  let svc: FeedbackDraftService;

  beforeEach(() => {
    fake = new FakeSupabase();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: fake },
        { provide: AuthService, useValue: { user: signal({ id: UID }), session: signal(null) } },
      ],
    });
    svc = TestBed.inject(FeedbackDraftService);
  });

  it('restores pin drafts with their route and spot (other device, same account)', async () => {
    fake.rows = [{ scope: PIN, feedback_id: null, body: 'Doppelt', images: [], updated_at: '2026-11-29T00:00:00Z', route: '/codex/ships', spot: SPOT }];
    await svc.ready();
    expect(fake.selects[0]).toContain('route, spot');
    expect(svc.entry(PIN)).toEqual(expect.objectContaining({ body: 'Doppelt', route: '/codex/ships', spot: SPOT }));
    expect(svc.locationOf(PIN)).toEqual({ route: '/codex/ships', spot: SPOT });
  });

  it('falls back to the old columns while the migration is not live', async () => {
    fake.legacy = true;
    fake.rows = [{ scope: 'user:new', feedback_id: null, body: 'alt', images: [], updated_at: '2026-11-29T00:00:00Z' }];
    await svc.ready();
    expect(fake.selects).toEqual([expect.stringContaining('route'), 'scope, feedback_id, body, images, updated_at']);
    expect(svc.entry('user:new')?.body).toBe('alt');
  });

  it('writes the picked place with the first staged value, and keeps it on every keystroke', async () => {
    await svc.ready();
    svc.placePin(PIN, '/codex/ships?q=c8', SPOT);
    svc.stage(PIN, 'R', []);
    svc.stage(PIN, 'Raketenwerfer', []);
    await svc.flush(PIN);
    expect(fake.upserts.at(-1)).toEqual(expect.objectContaining({ scope: PIN, body: 'Raketenwerfer', route: '/codex/ships?q=c8', spot: SPOT, feedback_id: null }));
  });

  it('never names the pin columns for an ordinary composer draft', async () => {
    await svc.ready();
    svc.stage(draftScopes.userNew, 'hallo', []);
    await svc.flush(draftScopes.userNew);
    expect('route' in fake.upserts.at(-1)!).toBe(false);
  });

  it('recognises a missing-column answer', () => {
    expect(isMissingColumnError({ code: '42703' })).toBe(true);
    expect(isMissingColumnError({ code: 'PGRST204' })).toBe(true);
    expect(isMissingColumnError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingColumnError(null)).toBe(false);
  });
});
