import { TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { SLOW_TICK_MS, SlowMotionService } from './slow-motion.service';
import { AmbientMotionService } from './ambient-motion.service';
import { OPERA_MODE, OPERA_TICK_MS } from './opera-mode';

describe('SlowMotionService', () => {
  let host: HTMLElement, style: HTMLStyleElement, stop: (() => void) | null;
  let slow: SlowMotionService, motion: AmbientMotionService;

  const add = (css: string, tag = 'sc-fusion-bar'): HTMLElement => {
    const scope = document.createElement(tag);
    const el = document.createElement('div');
    el.style.cssText = css;
    scope.appendChild(el);
    host.appendChild(scope);
    return el;
  };
  const only = (el: Element): CSSAnimation => el.getAnimations()[0] as CSSAnimation;

  beforeEach(() => {
    // A spec that ran earlier may have left it: it pauses these animations from the stylesheet.
    document.documentElement.classList.remove('sc-motion-paused');
    host = document.body.appendChild(document.createElement('div'));
    style = document.head.appendChild(document.createElement('style'));
    style.textContent = '@keyframes sm-test { to { opacity: 0.5; } }';
    stop = null;
    slow = TestBed.inject(SlowMotionService);
    motion = TestBed.inject(AmbientMotionService);
  });

  afterEach(() => {
    stop?.();
    document.documentElement.classList.remove('sc-motion-paused');
    host.remove();
    style.remove();
  });

  it('pauses an endless background animation and advances it by the clock', fakeAsync(() => {
    const el = add('animation: sm-test 10s linear infinite');
    stop = slow.start();
    const a = only(el);
    expect(a.playState === 'paused' || a.pending).toBe(true);
    // Its first step ends a pending pause, whose time still follows the real clock.
    // (The step runs in the frame after the timer: one 16 ms frame later.)
    tick(SLOW_TICK_MS + 16);
    const t0 = Number(a.currentTime);
    tick(SLOW_TICK_MS * 3);
    expect(Number(a.currentTime) - t0).toBeCloseTo(SLOW_TICK_MS * 3, -1);
    stop();
    stop = null;
    discardPeriodicTasks();
  }));

  it('steps half as often in Opera, at the same speed (#574)', fakeAsync(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: OPERA_MODE, useValue: true }] });
    const el = add('animation: sm-test 10s linear infinite');
    stop = TestBed.inject(SlowMotionService).start();
    const a = only(el);
    tick(OPERA_TICK_MS + 16);
    const t0 = Number(a.currentTime);
    tick(SLOW_TICK_MS);
    expect(Number(a.currentTime), 'no step yet').toBe(t0);
    tick(OPERA_TICK_MS * 3 - SLOW_TICK_MS);
    expect(Number(a.currentTime) - t0).toBeCloseTo(OPERA_TICK_MS * 3, -1);
    stop();
    stop = null;
    discardPeriodicTasks();
  }));

  it('leaves finite animations and anything outside the background alone', fakeAsync(() => {
    const finite = add('animation: sm-test 10s linear 3');
    const foreign = add('animation: sm-test 10s linear infinite', 'section');
    stop = slow.start();
    tick(SLOW_TICK_MS);
    expect(only(finite).playState).toBe('running');
    expect(only(foreign).playState).toBe('running');
    stop();
    stop = null;
    discardPeriodicTasks();
  }));

  it('stands still while the CSS holds the animation', fakeAsync(() => {
    const el = add('animation: sm-test 10s linear infinite paused');
    stop = slow.start();
    const t0 = Number(only(el).currentTime);
    tick(SLOW_TICK_MS * 3);
    expect(Number(only(el).currentTime)).toBe(t0);
    stop();
    stop = null;
    discardPeriodicTasks();
  }));

  it('stops while the page is hidden and takes no jump when it shows again', fakeAsync(() => {
    const el = add('animation: sm-test 10s linear infinite');
    stop = slow.start();
    tick(SLOW_TICK_MS);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(motion.running()).toBe(false);
    const t0 = Number(only(el).currentTime);
    tick(5000);
    expect(Number(only(el).currentTime), 'hidden').toBe(t0);
    visibility.mockRestore();
    document.dispatchEvent(new Event('visibilitychange'));
    tick(SLOW_TICK_MS);
    expect(Number(only(el).currentTime) - t0, 'no jump').toBeLessThan(SLOW_TICK_MS * 2);
    stop();
    stop = null;
    discardPeriodicTasks();
  }));

  it('takes over an animation as soon as it starts', fakeAsync(() => {
    stop = slow.start();
    const el = add('animation: sm-test 10s linear infinite');
    expect(only(el).playState).toBe('running');
    el.dispatchEvent(new AnimationEvent('animationstart', { bubbles: true }));
    expect(only(el).pending || only(el).playState === 'paused').toBe(true);
    stop();
    stop = null;
    discardPeriodicTasks();
  }));

  it('finishes an adopted animation at its end, so its finish handlers run', fakeAsync(() => {
    const el = document.createElement('div');
    host.appendChild(el);
    const a = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    const finish = vi.spyOn(a, 'finish');
    stop = slow.start();
    slow.adopt(a);
    tick(SLOW_TICK_MS * 5);
    expect(finish).toHaveBeenCalled();
    stop();
    stop = null;
    discardPeriodicTasks();
  }));

  it('hands the animations back when stopped', fakeAsync(() => {
    const el = add('animation: sm-test 10s linear infinite');
    stop = slow.start();
    tick(SLOW_TICK_MS);
    stop();
    stop = null;
    expect(only(el).playState === 'running' || only(el).pending).toBe(true);
    discardPeriodicTasks();
  }));
});
