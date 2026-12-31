import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AmbientMotionService } from './ambient-motion.service';
import { MotionPrefsService } from './motion-prefs.service';

describe('AmbientMotionService', () => {
  const root = document.documentElement;
  const pauseWhenInactive = signal(false);
  let state: DocumentVisibilityState;
  let prefsAsked: number;

  const blur = (): void => void window.dispatchEvent(new Event('blur'));
  const focus = (): void => void window.dispatchEvent(new Event('focus'));
  const show = (next: DocumentVisibilityState): void => {
    state = next;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const paused = (): boolean => root.classList.contains('sc-motion-paused');

  beforeEach(() => {
    pauseWhenInactive.set(false);
    prefsAsked = 0;
    state = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    TestBed.configureTestingModule({
      providers: [{ provide: MotionPrefsService, useFactory: () => (prefsAsked++, { pauseWhenInactive }) }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    expect(paused(), 'the class goes with the service').toBe(false);
  });

  it('keeps running when only the focus is gone', () => {
    const motion = TestBed.inject(AmbientMotionService);
    const seen: boolean[] = [];
    motion.onChange((r) => seen.push(r));
    expect(prefsAsked, 'nothing to ask the account yet').toBe(0);
    blur();
    TestBed.tick();
    expect(motion.running()).toBe(true);
    expect(paused()).toBe(false);
    expect(seen).toEqual([]);
    expect(motion.focused(), 'what measures the device can still tell').toBe(false);
    focus();
    expect(motion.focused()).toBe(true);
  });

  it('stands still while the page is hidden, class and listeners alike', () => {
    const motion = TestBed.inject(AmbientMotionService);
    const seen: boolean[] = [];
    const off = motion.onChange((r) => seen.push(r));
    show('hidden');
    expect(motion.running()).toBe(false);
    expect(paused()).toBe(true);
    show('hidden');
    expect(seen, 'a repeat changes nothing').toEqual([false]);
    show('visible');
    expect(motion.running()).toBe(true);
    expect(paused()).toBe(false);
    expect(seen).toEqual([false, true]);
    off();
    show('hidden');
    expect(seen.length, 'unsubscribed').toBe(2);
  });

  it('a page that starts in a background tab starts paused', () => {
    state = 'hidden';
    const motion = TestBed.inject(AmbientMotionService);
    expect(motion.running()).toBe(false);
    expect(paused()).toBe(true);
    show('visible');
    expect(motion.running()).toBe(true);
  });

  it('with the setting on it pauses without focus too, and shows again only with focus', () => {
    pauseWhenInactive.set(true);
    const motion = TestBed.inject(AmbientMotionService);
    expect(motion.running(), 'focused').toBe(true);
    blur();
    expect(motion.running()).toBe(false);
    expect(paused()).toBe(true);
    show('hidden');
    show('visible');
    expect(motion.running(), 'visible, still no focus').toBe(false);
    focus();
    expect(motion.running()).toBe(true);
    expect(paused()).toBe(false);
  });

  it('a change of the setting takes effect while the focus is elsewhere', () => {
    const motion = TestBed.inject(AmbientMotionService);
    const seen: boolean[] = [];
    motion.onChange((r) => seen.push(r));
    blur();
    pauseWhenInactive.set(true);
    TestBed.tick();
    expect(paused()).toBe(true);
    pauseWhenInactive.set(false);
    TestBed.tick();
    expect(paused()).toBe(false);
    expect(seen).toEqual([false, true]);
  });

  it('focus moving into an embedded frame does not count as leaving', () => {
    pauseWhenInactive.set(true);
    const motion = TestBed.inject(AmbientMotionService);
    const frame = document.body.appendChild(document.createElement('iframe'));
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame);
    blur();
    expect(motion.running()).toBe(true);
    frame.remove();
  });
});
