import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MinuteClockService } from './minute-clock.service';

describe('MinuteClockService', () => {
  it('leaves the app stable while its timer runs: the service worker waits for that', async () => {
    const app = TestBed.inject(ApplicationRef);
    TestBed.inject(MinuteClockService);
    await expect(app.whenStable()).resolves.toBeUndefined();
  });

  it('moves on when the tab comes back', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const clock = TestBed.inject(MinuteClockService);
    expect(clock.now()).toBe(1_000);
    now.mockReturnValue(90_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(clock.now()).toBe(90_000);
    now.mockRestore();
  });
});
