import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { ItemArtPrefsService } from '../codex/item-art-prefs.service';
import { AccountPrefsService, PREFS_RETRY_MAX_MS, PREFS_RETRY_MS } from './account-prefs.service';
import { SupabaseClientProvider } from './supabase.client';

/**
 * `AccountPrefsService` is what makes a view choice (the Holodeck comparison
 * group) follow the user to another browser. Pinned here: nothing is known
 * until the account's map loaded, a write is one merged key, signed out
 * nothing is written.
 */
describe('AccountPrefsService', () => {
  let user: ReturnType<typeof signal<{ id: string } | null>>;
  let rpc: Mock;
  let stored: Record<string, unknown> | null;
  let failReads = 0;
  let reads = 0;

  function setup(initial: { id: string } | null) {
    user = signal<{ id: string } | null>(initial);
    reads = 0;
    stored = { 'codex.rankScope': 'career' };
    rpc = vi.fn().mockName('rpc').mockResolvedValue({ data: null, error: null });
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: () =>
        Promise.resolve(
          (reads++, failReads-- > 0)
            ? { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } }
            : { data: stored ? { ui_prefs: stored } : null, error: null },
        ),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        { provide: SupabaseClientProvider, useValue: { client: { from: () => query, rpc } } },
      ],
    });
    return TestBed.inject(AccountPrefsService);
  }

  async function settle(): Promise<void> {
    TestBed.tick();
    await Promise.resolve();
    await Promise.resolve();
  }

  it('stays unknown (null) while signed out', async () => {
    const svc = setup(null);
    await settle();
    expect(svc.prefs()).toBeNull();
  });

  it("loads the signed-in account's map", async () => {
    const svc = setup({ id: 'u1' });
    await settle();
    expect(svc.prefs()).toEqual({ 'codex.rankScope': 'career' });
  });

  it('writes one key through set_ui_pref and updates the signal at once', async () => {
    const svc = setup({ id: 'u1' });
    await settle();
    svc.set('codex.rankScope', 'role');
    expect(svc.prefs()?.['codex.rankScope']).toBe('role');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('set_ui_pref', { pref_key: 'codex.rankScope', pref_value: 'role' });
  });

  it('writes nothing when the account already holds that value', async () => {
    const svc = setup({ id: 'u1' });
    await settle();
    svc.set('codex.rankScope', 'career');
    svc.set('absent.key', null);
    expect(rpc).not.toHaveBeenCalled();
    svc.set('codex.rankScope', null);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('set_ui_pref', { pref_key: 'codex.rankScope', pref_value: null });
  });

  it('still writes while the map has not loaded yet', async () => {
    const svc = setup({ id: 'u1' });
    svc.set('codex.rankScope', 'career');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('set_ui_pref', { pref_key: 'codex.rankScope', pref_value: 'career' });
  });

  it('stays unknown after a failed read, so nobody stores defaults over it, and asks again', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
    try {
      failReads = 1;
      const svc = setup({ id: 'u1' });
      await settle();
      expect(svc.prefs()).toBeNull();
      await vi.advanceTimersByTimeAsync(PREFS_RETRY_MS);
      expect(svc.prefs()).toEqual({ 'codex.rankScope': 'career' });
    } finally {
      failReads = 0;
      vi.useRealTimers();
    }
  });

  it('keeps a choice made while the map was still loading', async () => {
    const svc = setup({ id: 'u1' });
    TestBed.tick();
    svc.set('codex.rankScope', 'role');
    await settle();
    expect(svc.prefs()).toEqual({ 'codex.rankScope': 'role' });
  });

  it('a choice before the read counts at once, but the map stays unknown', async () => {
    const svc = setup({ id: 'u1' });
    const art = TestBed.inject(ItemArtPrefsService);
    TestBed.tick();
    art.set('icons');
    art.set('icons');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(art.art()).toBe('icons');
    expect(svc.prefs()).toBeNull();
    await settle();
    expect(svc.prefs()).toEqual({ 'codex.rankScope': 'career', 'codex.itemArt': 'icons' });
    art.set('renders');
    expect(art.art()).toBe('renders');
  });

  describe('the retry of a failed read', () => {
    let hidden = false;
    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
      hidden = false;
      vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
      failReads = Infinity;
    });
    afterEach(() => {
      failReads = 0;
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('backs off up to a cap', async () => {
      setup({ id: 'u1' });
      await settle();
      expect(reads).toBe(1);
      await vi.advanceTimersByTimeAsync(PREFS_RETRY_MS);
      expect(reads).toBe(2);
      await vi.advanceTimersByTimeAsync(PREFS_RETRY_MS);
      expect(reads).toBe(2);
      await vi.advanceTimersByTimeAsync(PREFS_RETRY_MS);
      expect(reads).toBe(3);
      await vi.advanceTimersByTimeAsync(10 * PREFS_RETRY_MAX_MS);
      const before = reads;
      await vi.advanceTimersByTimeAsync(3 * PREFS_RETRY_MAX_MS);
      expect(reads - before).toBe(3);
    });

    it('waits while the tab is hidden and reads once when it is back', async () => {
      setup({ id: 'u1' });
      await settle();
      hidden = true;
      await vi.advanceTimersByTimeAsync(5 * PREFS_RETRY_MAX_MS);
      expect(reads).toBe(1);
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(reads).toBe(2);
    });

    it('runs one chain only, also after A, B, A', async () => {
      setup({ id: 'a' });
      await settle();
      for (const id of ['b', 'a']) {
        user.set({ id });
        await settle();
      }
      expect(reads).toBe(3);
      await vi.advanceTimersByTimeAsync(PREFS_RETRY_MS);
      expect(reads).toBe(4);
      user.set(null);
      await settle();
      await vi.advanceTimersByTimeAsync(5 * PREFS_RETRY_MAX_MS);
      expect(reads).toBe(4);
    });
  });

  it('writes nothing while signed out', async () => {
    const svc = setup(null);
    await settle();
    svc.set('codex.rankScope', 'role');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('forgets the map on sign-out', async () => {
    const svc = setup({ id: 'u1' });
    await settle();
    user.set(null);
    await settle();
    expect(svc.prefs()).toBeNull();
  });
});
