import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AccountPrefsService } from './account-prefs.service';
import { MotionPrefsService, PAUSE_WHEN_INACTIVE_KEY } from './motion-prefs.service';

describe('MotionPrefsService', () => {
  const prefs = signal<Record<string, unknown> | null>(null);
  const writes: [string, unknown][] = [];

  beforeEach(() => {
    prefs.set(null);
    writes.length = 0;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AccountPrefsService,
          useValue: { value: (k: string) => prefs()?.[k], set: (k: string, v: unknown) => writes.push([k, v]) },
        },
      ],
    });
  });

  it('is off by default and follows the account', () => {
    const svc = TestBed.inject(MotionPrefsService);
    expect(svc.pauseWhenInactive(), 'signed out or not loaded yet').toBe(false);
    prefs.set({});
    expect(svc.pauseWhenInactive()).toBe(false);
    prefs.set({ [PAUSE_WHEN_INACTIVE_KEY]: true });
    expect(svc.pauseWhenInactive()).toBe(true);
  });

  it('stores the choice and clears the key for the default', () => {
    const svc = TestBed.inject(MotionPrefsService);
    svc.setPauseWhenInactive(true);
    svc.setPauseWhenInactive(false);
    expect(writes).toEqual([
      [PAUSE_WHEN_INACTIVE_KEY, true],
      [PAUSE_WHEN_INACTIVE_KEY, null],
    ]);
    // The rule set_ui_pref enforces on the server.
    expect(PAUSE_WHEN_INACTIVE_KEY).toMatch(/^[a-z][a-zA-Z0-9._-]{0,63}$/);
  });
});
