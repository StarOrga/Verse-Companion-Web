import { Injectable, NgZone, inject } from '@angular/core';
import { AmbientMotionService } from './ambient-motion.service';
import { OPERA_MODE, OPERA_TICK_MS } from './opera-mode';
import { scrollingNow, watchScrollActivity } from './scroll-activity';

/** The background's frame rate, the same 15 Hz as the planet and the moons. */
export const SLOW_TICK_MS = 66;
const HOLD_CHECK_MS = 1000;
/** A throttled timer must not make the background jump. */
const MAX_STEP_MS = 250;
/** Where endless animations are background and not feedback the user waits for. */
const SCOPE = 'sc-shell-scene, sc-fusion-bar, sc-verse-briefing';

interface Driven {
  /** Its CSS says paused: the stage's pause button, a phase that does not show it. */
  held: boolean;
  end: number;
}

/**
 * Runs the endless background animations at 15 Hz instead of at the display's rate.
 *
 * One running animation, however tiny, makes the browser produce and draw whole
 * frames at the display's rate: three 5 px stars alone cost about half a core at
 * 150 Hz (2026-11-06). So the page's cost at rest follows from how often anything
 * moves, not from what moves. Slow, soft motion loses nothing visible at 15 Hz.
 *
 * Each animation is paused and its time advanced by hand. While the background may
 * not run (AmbientMotionService) the clock stops entirely; the stylesheet's own pause
 * holds what is new. In Opera it steps half as often (opera-mode.ts).
 */
@Injectable({ providedIn: 'root' })
export class SlowMotionService {
  private readonly motion = inject(AmbientMotionService);
  private readonly zone = inject(NgZone);
  private readonly tickMs = inject(OPERA_MODE) ? OPERA_TICK_MS : SLOW_TICK_MS;
  private readonly driven = new Map<Animation, Driven>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private holdTimer: ReturnType<typeof setInterval> | null = null;
  private holdFrame = 0;
  private tickFrame = 0;
  private last = 0;

  /** Starts the clock. Returns the function that stops it and hands every animation back. */
  start(): () => void {
    watchScrollActivity();
    const stopMotion = this.motion.onChange((running) => (running ? this.run() : this.halt()));
    const onStart = (e: Event) => this.take(e.target);
    this.zone.runOutsideAngular(() => document.addEventListener('animationstart', onStart, true));
    if (typeof document.getAnimations === 'function') document.getAnimations().forEach((a) => this.consider(a));
    this.readHolds();
    if (this.motion.running()) this.run();
    return () => {
      stopMotion();
      document.removeEventListener('animationstart', onStart, true);
      this.halt();
      for (const a of this.driven.keys()) a.play();
      this.driven.clear();
    };
  }

  /** Takes over an animation the caller just started. */
  adopt(anim: Animation): void {
    anim.pause();
    this.driven.set(anim, { held: false, end: Number(anim.effect?.getComputedTiming().endTime ?? Infinity) });
  }

  private run(): void {
    if (this.tickTimer !== null) return;
    this.last = Date.now();
    this.readHolds();
    this.zone.runOutsideAngular(() => {
      // The step itself runs in the next frame, where the style is computed anyway: from the
      // timer, reading an animation's state forced a whole-document recalculation in the middle
      // of a scroll morph (a 55–80 ms task in the Wave 2d trace of the /codex dock).
      this.tickTimer = setInterval(() => {
        this.tickFrame ||= requestAnimationFrame(() => {
          this.tickFrame = 0;
          this.tick();
        });
      }, this.tickMs);
      this.holdTimer = setInterval(() => {
        this.holdFrame ||= requestAnimationFrame(() => {
          this.holdFrame = 0;
          this.readHolds();
        });
      }, HOLD_CHECK_MS);
    });
  }

  private halt(): void {
    if (this.tickTimer !== null) clearInterval(this.tickTimer);
    if (this.holdTimer !== null) clearInterval(this.holdTimer);
    if (this.holdFrame) cancelAnimationFrame(this.holdFrame);
    if (this.tickFrame) cancelAnimationFrame(this.tickFrame);
    this.tickTimer = this.holdTimer = null;
    this.holdFrame = this.tickFrame = 0;
  }

  private tick(): void {
    const now = Date.now();
    const step = Math.min(now - this.last, MAX_STEP_MS);
    this.last = now;
    // While the page scrolls the background holds still: each step restyles (and repaints) every
    // driven animation on the main thread, which cost a scroll frame in every fourth one at 15 Hz
    // (the Verse hub's stage -> hub glide). A blink or a drift standing still for the length of a
    // glide does not show; the clock goes on from where it stood.
    if (scrollingNow()) return;
    // Read every state first, then write: a CSS animation's getters flush pending style, so a
    // read after a write recalculated the style again, once per driven animation.
    const steps: [Animation, number, number][] = [];
    for (const [anim, d] of this.driven) {
      if (anim.playState === 'idle' || anim.playState === 'finished') this.driven.delete(anim);
      else if (!d.held) steps.push([anim, Number(anim.currentTime ?? 0) + step, d.end]);
    }
    for (const [anim, t, end] of steps) {
      if (t >= end) {
        this.driven.delete(anim);
        anim.finish();
      } else {
        anim.currentTime = t;
      }
    }
  }

  /** A new animation has started on `target` (or one of its pseudo-elements). */
  private take(target: EventTarget | null): void {
    if (!(target instanceof Element) || !target.closest(SCOPE)) return;
    for (const anim of target.getAnimations({ subtree: true })) this.consider(anim);
  }

  private consider(anim: Animation): void {
    if (this.driven.has(anim) || !(anim instanceof CSSAnimation) || !(anim.effect instanceof KeyframeEffect)) return;
    const target = anim.effect.target;
    if (!target?.closest(SCOPE) || anim.effect.getComputedTiming().iterations !== Infinity) return;
    anim.pause();
    this.driven.set(anim, { held: false, end: Infinity });
  }

  /**
   * Reads which animations their CSS holds. Inside a frame, where the style is computed
   * anyway: from a timer this was a forced recalculation, once 74 ms right after a page change.
   */
  private readHolds(): void {
    // A style read per animation: not in a scroll frame (it comes back within a second).
    if (scrollingNow()) return;
    for (const [anim, d] of this.driven) {
      if (!(anim instanceof CSSAnimation) || !(anim.effect instanceof KeyframeEffect) || !anim.effect.target) continue;
      d.held = getComputedStyle(anim.effect.target, anim.effect.pseudoElement ?? undefined).animationPlayState.includes('paused');
    }
  }
}
