import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, Signal, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { USER_EVENTS } from '../../core/fragment-scroll';
import type { FeedbackSpot } from '../feedback-context';
import { locateSpot, pinViewport, rectOf } from './pin-placement';
import { Box, SPOT_FLASH_MS, SPOT_PATIENCE_MS, SPOT_WAIT_MS, SpotJump, bringIntoPlace, goNear, inPlace, isTall, visibleBox } from './spot-jump';

/**
 * The last part of „Hingehen“ (#549), one for both feedback panels: the page is there, now its spot is looked for,
 * scrolled to and pointed out. The pins layer of the dock draws its pins around it, `SpotJumpService` uses it alone
 * for the classic panel.
 */

/** A spot that will not come into view (a closed drawer) is not pulled at forever. */
const MAX_PULLS = 5;
/** A scroll position is reached step by step while a long page fills in. */
const MAX_PULLS_TALL = 40;

/** The frame around a spot. It blinks twice; nothing is drawn without a box. */
@Component({
  selector: 'sc-spot-flash',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (box(); as f) {
      <div class="spot" [style.left.px]="f.x" [style.top.px]="f.y" [style.width.px]="f.w" [style.height.px]="f.h" aria-hidden="true"></div>
    }
  `,
  styles: [`
    /* ds-new: the spot a topic is about blinks twice after „Hingehen“, in the look of the capture flash; StarUI candidate "spot flash". */
    .spot { position: fixed; z-index: 1345; box-sizing: border-box; pointer-events: none; border: 2px solid var(--sc-accent); border-radius: 4px;
      background: color-mix(in srgb, var(--sc-accent) 14%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--sc-accent) 28%, transparent);
      animation: spot-blink 1s ease-in-out 2 both; }
    @keyframes spot-blink { 0%, 100% { opacity: 0; } 25%, 65% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .spot { animation: none; } }
  `],
})
export class SpotFlashComponent {
  readonly box = input<Box | null>(null);
}

/** Bumped on scroll / resize / DOM change while `live`: every placement on the page is re-read from it. Injection context. */
export function pageTick(live: Signal<boolean>): Signal<number> {
  const tick = signal(0);
  let frame = 0;
  const bump = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      tick.update((n) => n + 1);
    });
  };
  let observer: MutationObserver | null = null;
  const stop = () => {
    window.removeEventListener('scroll', bump, true);
    window.removeEventListener('resize', bump);
    observer?.disconnect();
    observer = null;
  };
  const zone = inject(NgZone);
  effect(() => {
    if (!live()) return stop();
    // Outside the zone: the frame's signal bump re-renders the pins; a zone listener ran a
    // whole-app change detection on every scroll event and DOM change on top of it.
    untracked(() => zone.runOutsideAngular(() => {
      window.addEventListener('scroll', bump, { capture: true, passive: true });
      window.addEventListener('resize', bump, { passive: true });
      // A page that renders late (lazy data) brings the element back: re-place then.
      observer = new MutationObserver(bump);
      const main = document.querySelector('main') ?? document.body;
      observer.observe(main, { childList: true, subtree: true });
      bump();
    }));
  });
  inject(DestroyRef).onDestroy(() => {
    stop();
    if (frame) cancelAnimationFrame(frame);
  });
  return tick.asReadonly();
}

export interface SpotFollowOptions {
  /** The jump once the router shows its page. */
  jump: Signal<SpotJump | null>;
  tick: Signal<number>;
  /** px at the bottom of the view that something else covers. */
  clear?: (jump: SpotJump) => number;
  /** The spot is not on its page any more. */
  lost: (topicId: string) => void;
  /** The spot was pointed out. */
  end: () => void;
}

export interface SpotFollow {
  /** The topic whose spot is still looked for: it is neither gone nor is its bubble shown at the wrong place. */
  looking: Signal<string | null>;
  /** The topic whose page or spot was reached and is pointed out right now. */
  found: Signal<string | null>;
  /** The visible part of the spot pointed out: looked up again on every tick, so a re-rendered element keeps its frame. */
  flash: Signal<Box | null>;
}

/**
 * „Hingehen“ on a card (#549) or a page tile (#554): once its page is there, wait (bounded) for the spot, scroll to
 * it and point it out; one that does not come leads as near as its record allows. While it is pointed out a page still
 * growing above it is scrolled after, until the reader moves on their own. Leaving the page ends the jump at its owner,
 * and with it all of this. Injection context.
 */
export function followSpot(o: SpotFollowOptions): SpotFollow {
  const zone = inject(NgZone);
  const looking = signal<string | null>(null);
  const found = signal<string | null>(null);
  const flashing = signal<FeedbackSpot | null>(null);
  const clear = (jump: SpotJump) => o.clear?.(jump) ?? 0;
  let active: SpotJump | null = null;
  let settled = false;
  let hold = false;
  let pulls = 0;
  let timer = 0;
  let patience = 0;
  // Outside the zone: a pending wait must not hold the app's stability back.
  const later = (run: () => void, ms: number) => zone.runOutsideAngular(() => window.setTimeout(run, ms));
  const letGo = () => {
    hold = false;
    for (const ev of USER_EVENTS) window.removeEventListener(ev, letGo);
  };
  const reset = () => {
    clearTimeout(timer);
    clearTimeout(patience);
    letGo();
    looking.set(null);
    found.set(null);
    flashing.set(null);
    settled = false;
    pulls = 0;
  };
  const settle = (jump: SpotJump, el: Element | null) => {
    settled = true;
    clearTimeout(timer);
    clearTimeout(patience);
    looking.set(null);
    found.set(jump.topicId);
    timer = later(() => {
      // A long page still filling in has not reached the author's scroll position yet: it stays on the way.
      const at = hold && locateSpot(jump.spot, document);
      if (at && isTall(at, jump.spot!, document) && !inPlace(at, jump.spot!, document)) timer = later(o.end, SPOT_WAIT_MS - SPOT_FLASH_MS);
      else o.end();
    }, SPOT_FLASH_MS);
    if (!el || !jump.spot) {
      if (!jump.spot) return;
      o.lost(jump.topicId);
      goNear(jump.spot, document);
      return;
    }
    if (!inPlace(el, jump.spot, document, clear(jump))) bringIntoPlace(el, jump.spot, document, clear(jump));
    flashing.set(jump.spot);
    hold = true;
    for (const ev of USER_EVENTS) window.addEventListener(ev, letGo, { passive: true });
  };
  effect(() => {
    const jump = o.jump();
    o.tick();
    untracked(() => {
      if (jump !== active) {
        reset();
        active = jump;
        if (jump) timer = later(() => settle(jump, locateSpot(jump.spot, document)), jump.spot ? SPOT_WAIT_MS : 0);
        if (jump?.spot) {
          looking.set(jump.topicId);
          patience = later(() => looking.set(null), SPOT_PATIENCE_MS);
        }
      }
      if (!jump?.spot) return;
      const el = locateSpot(jump.spot, document);
      if (!el) return;
      if (!settled) settle(jump, el);
      else if (hold && pulls < (isTall(el, jump.spot, document) ? MAX_PULLS_TALL : MAX_PULLS) && !inPlace(el, jump.spot, document, clear(jump))) {
        pulls++;
        bringIntoPlace(el, jump.spot, document, clear(jump));
      }
    });
  });
  inject(DestroyRef).onDestroy(() => {
    clearTimeout(timer);
    clearTimeout(patience);
    letGo();
  });
  return {
    looking: looking.asReadonly(),
    found: found.asReadonly(),
    flash: computed(() => {
      o.tick();
      const el = locateSpot(flashing(), document);
      return el && visibleBox(rectOf(el), pinViewport(document), 4);
    }),
  };
}
