import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  NgZone,
  computed,
  effect,
  inject,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { USER_EVENTS } from '../../core/fragment-scroll';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { ViewportModeService } from '../../core/viewport-mode';
import type { FeedbackSpot } from '../feedback-context';
import { DockPin, DockPinTone, pinTone } from './dock-pins';
import { FeedbackDockService } from './feedback-dock.service';
import { besideOthers, locateSpot, pinPoint, pinSize, pinViewport, placePin, rectOf } from './pin-placement';
import { SPOT_FLASH_MS, SPOT_PATIENCE_MS, SPOT_WAIT_MS, SpotJump, bringIntoPlace, goNear, inPlace, isTall, visibleBox } from './spot-jump';
import { TopicBubbleComponent } from './topic-bubble.component';

/** A spot that will not come into view (a closed drawer) is not pulled at forever. */
const MAX_PULLS = 5;
/** A scroll position is reached step by step while a long page fills in. */
const MAX_PULLS_TALL = 40;
/** Share of a phone's height the bubble's sheet may take; the spot is scrolled above it. */
const PHONE_SHEET_SHARE = 0.55;

interface AnchoredPin {
  pin: DockPin;
  tone: DockPinTone;
  el: Element;
  x: number;
  y: number;
}

interface TopPin {
  pin: DockPin;
  tone: DockPinTone;
  reason: 'gone' | 'none';
}

/**
 * The pins on the page (A7, A8, A9) — drawn only while the dock is open. In the
 * pins view the page steps back behind them and they stand larger; „Hingehen“
 * on a card and a page tile land here: the spot scrolls into view and blinks, its
 * pin pulses, and from a card its topic opens in the bubble beside it (#554).
 *
 * An anchored pin sits on its element's top-right corner and follows it on
 * scroll and resize (fixed positioning, re-measured once per frame while
 * something moves). A pin whose element is not on the page any more moves into
 * the strip at the page top with „Stelle nicht mehr da“ (r2-gone = top).
 */
@Component({
  selector: 'sc-feedback-pins-layer',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective, NgTemplateOutlet, TopicBubbleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pinsView()) { <div class="dim" animate.enter="dim-in" aria-hidden="true"></div> }
    @if (flash(); as f) {
      <div class="spot" [style.left.px]="f.x" [style.top.px]="f.y" [style.width.px]="f.w" [style.height.px]="f.h" aria-hidden="true"></div>
    }
    @if (visible()) {
      @for (a of anchored(); track a.pin.id) {
        <button type="button" class="pin" [class]="'pin t-' + a.tone" [class.is-big]="pinsView()" [class.is-hit]="hit() === a.pin.id"
                [style.left.px]="a.x" [style.top.px]="a.y"
                [attr.aria-label]="('feedbackDock.status.' + a.pin.state | translate) + ': ' + (a.pin.title || ('feedbackDock.pin.untitled' | translate))"
                [scTooltip]="a.pin.title || ('feedbackDock.pin.untitled' | translate)"
                (click)="pinOpen.emit(a.pin)">
          <ng-container *ngTemplateOutlet="glyph; context: { $implicit: a }" />
        </button>
      }
      @if (top().length) {
        <div class="top" role="group" [attr.aria-label]="'feedbackDock.pin.topGroup' | translate">
          @for (t of top(); track t.pin.id) {
            <button type="button" class="gone" [class.is-hit]="hit() === t.pin.id" (click)="pinOpen.emit(t.pin)">
              <span class="pin static" [class]="'pin static t-' + t.tone" aria-hidden="true">
                <ng-container *ngTemplateOutlet="glyph; context: { $implicit: t }" />
              </span>
              <span class="gt">{{ t.pin.title || ('feedbackDock.pin.untitled' | translate) }}</span>
              <span class="gr">· {{ (t.reason === 'gone' ? 'feedbackDock.pin.gone' : 'feedbackDock.pin.wholePage') | translate }}</span>
            </button>
          }
        </div>
      }
    }

    @if (bubble(); as b) { <sc-topic-bubble [topic]="b.topic" [spot]="b.spot" [pin]="b.pin" /> }

    <!-- A pin carries no number (#486): the filter chips of the panel count the topics; a question keeps its „!“. -->
    <ng-template #glyph let-p>
      @if (p.pin.state === 'waiting') { ! }
    </ng-template>
  `,
  styles: [`
    /* ds-new: feedback pin — pin-drop shape (radius 50% 50% 50% 2px), 28px, StarUI candidate "feedback pin". */
    .pin { position: fixed; z-index: 1350; display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0;
      border: 0; border-radius: 50% 50% 50% 2px; background: var(--sc-accent); color: var(--sc-bg-0);
      font: 700 max(0.8rem, var(--sc-fs-floor)) / 1 var(--sc-font-body); cursor: pointer;
      box-shadow: 0 0 0 2px var(--sc-bg-0), 0 6px 14px rgba(0, 0, 0, 0.5); transition: transform 120ms ease-out; }
    .pin.is-big { width: 36px; height: 36px; font-size: 15px; }
    .is-hit { animation: pin-hit 0.9s ease-out 2; }
    @keyframes pin-hit { 0% { outline: 0 solid color-mix(in srgb, var(--sc-accent) 70%, transparent); } 100% { outline: 20px solid transparent; } }
    /* ds-new: the spot a topic is about blinks twice after „Hingehen“, in the look of the capture flash; StarUI candidate "spot flash". */
    .spot { position: fixed; z-index: 1345; box-sizing: border-box; pointer-events: none; border: 2px solid var(--sc-accent); border-radius: 4px;
      background: color-mix(in srgb, var(--sc-accent) 14%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--sc-accent) 28%, transparent);
      animation: spot-blink 1s ease-in-out 2 both; }
    @keyframes spot-blink { 0%, 100% { opacity: 0; } 25%, 65% { opacity: 1; } }
    /* ds-ok: in the pins view the page steps back so the pins read as the content. */
    .dim { position: fixed; inset: 0; z-index: 1340; background: color-mix(in srgb, var(--sc-bg-0) 42%, transparent); pointer-events: none; }
    .dim-in { animation: dim-in 0.2s ease; }
    @keyframes dim-in { from { opacity: 0; } }
    .pin:hover { transform: translateY(-1px) scale(1.06); }
    .pin:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sc-bg-0), var(--sc-focus-ring); }
    .pin.t-warning { background: var(--sc-warning); }
    .pin.t-hot { background: var(--sc-accent-hot); color: var(--sc-fg-0); }
    .pin.t-muted { background: var(--sc-fg-2); }
    .pin.t-accent { background: var(--sc-accent); }
    .pin svg { width: 17px; height: 17px; }
    .pin.static { position: static; width: 24px; height: 24px; box-shadow: none; flex: none; }
    .pin.static svg { width: 14px; height: 14px; }
    /* A9 strip: the pins whose place is gone, at the page top under the header. */
    .top { position: fixed; z-index: 1350; top: calc(var(--sc-chrome-top, 24px) + 56px); left: 50%; transform: translateX(-50%);
      display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; max-width: calc(100vw - 16px); }
    .gone { display: inline-flex; align-items: center; gap: 8px; max-width: min(520px, calc(100vw - 16px)); min-height: 36px;
      padding: 4px 12px 4px 6px; border: 1px dashed var(--sc-border); border-radius: 999px;
      background: color-mix(in srgb, var(--sc-bg-1) 95%, transparent); box-shadow: 0 6px 14px rgba(0, 0, 0, 0.4);
      font: inherit; font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-1); cursor: pointer; }
    .gone:hover { border-color: var(--sc-accent); }
    .gone:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .gt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .gr { flex: none; color: var(--sc-fg-2); font-style: italic; }
    /* Phones: 28px mark, 44px touch target (round 4, r4-s5). */
    @media (pointer: coarse) {
      .pin:not(.static)::after { content: ''; position: absolute; inset: -8px; }
      .gone { min-height: 44px; }
    }
    @media (prefers-reduced-motion: reduce) { .pin { transition: none; } .is-hit, .dim-in, .spot { animation: none; } }
  `],
})
export class FeedbackPinsLayerComponent {
  private readonly dock = inject(FeedbackDockService);
  private readonly phone = inject(ViewportModeService).phone;

  /** A pin was opened: the dock brings its topic up. */
  readonly pinOpen = output<DockPin>();

  readonly visible = computed(() => this.dock.shownPins().length > 0);
  readonly pinsView = computed(() => this.dock.shownView() === 'pins');
  /** The pin pointed out after a jump to its page. */
  readonly hit = signal<string | null>(null);
  /** The spot pointed out after a jump: looked up again on every tick, so a re-rendered element keeps its frame. */
  private readonly flashing = signal<FeedbackSpot | null>(null);
  readonly flash = computed(() => {
    this.tick();
    const el = locateSpot(this.flashing(), document);
    return el && visibleBox(rectOf(el), pinViewport(document), 4);
  });
  /** The topic whose spot is still looked for: it is neither gone nor is its bubble shown at the wrong place. */
  private readonly looking = signal<string | null>(null);
  /** The open topic's bubble: the visible part of its spot and its pin, both null when it hangs in the strip at the page top. */
  protected readonly bubble = computed(() => {
    this.tick();
    const topic = this.dock.spotTopic();
    if (!topic || this.looking() === topic.id) return null;
    const where = placePin(topic.spot, document);
    if (where.kind === 'top') return { topic, spot: null, pin: null };
    const vp = pinViewport(document);
    const size = pinSize(true);
    const rect = rectOf(where.el);
    const own = this.anchored().find((a) => a.pin.topicId === topic.id) ?? pinPoint(rect, vp, size);
    return { topic, spot: visibleBox(rect, vp), pin: { x: own.x, y: own.y, ...size } };
  });
  /** Something to place: pins, or a spot a jump is looking for (a finished topic has no pin). */
  private readonly live = computed(() => this.visible() || !!this.dock.arrivedJump());
  /** Bumped on scroll / resize / DOM change: every placement is re-read from it. */
  private readonly tick = signal(0);

  private readonly placed = computed(() => {
    this.tick();
    const anchored: AnchoredPin[] = [];
    const top: TopPin[] = [];
    if (!this.visible()) return { anchored, top };
    // Without the scrollbar, and at each pin's own size: nothing of a pin is cut off (#468).
    const vp = pinViewport(document);
    const big = this.pinsView();
    this.dock.shownPins().forEach((pin) => {
      const tone = pinTone(pin.state);
      const where = placePin(pin.spot, document);
      if (where.kind === 'top') {
        if (where.reason === 'gone' && pin.topicId === this.looking()) return;
        top.push({ pin, tone, reason: where.reason });
        return;
      }
      const size = pinSize(big);
      const p = pinPoint(rectOf(where.el), vp, size);
      if (p.visible) anchored.push({ pin, tone, el: where.el, ...besideOthers(p, size, anchored) });
    });
    return { anchored, top };
  });
  readonly anchored = computed(() => this.placed().anchored);
  readonly top = computed(() => this.placed().top);

  constructor() {
    let frame = 0;
    const bump = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        this.tick.update((n) => n + 1);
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
      if (!this.live()) return stop();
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

    this.followJumps(zone);
  }

  /**
   * „Hingehen“ on a card (#549) or a page tile (#554): once its page is there, wait (bounded) for the spot, scroll to
   * it and point it out; one that does not come leads as near as its record allows. While it is pointed out a page still growing above it is scrolled after, until the
   * reader moves on their own. Leaving the page ends the jump in the dock service, and with it all of this.
   */
  private followJumps(zone: NgZone): void {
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
      this.looking.set(null);
      this.hit.set(null);
      this.flashing.set(null);
      settled = false;
      pulls = 0;
    };
    // On a phone the bubble is a sheet above the bar: the spot goes above it.
    const clear = (jump: SpotJump) => (jump.bubble && this.phone() ? Math.round(document.documentElement.clientHeight * PHONE_SHEET_SHARE) : 0);
    const settle = (jump: SpotJump, el: Element | null) => {
      settled = true;
      clearTimeout(timer);
      clearTimeout(patience);
      this.looking.set(null);
      this.hit.set(`topic:${jump.topicId}`);
      const end = () => this.dock.endJump();
      timer = later(() => {
        // A long page still filling in has not reached the author's scroll position yet: it stays on the way.
        const at = hold && locateSpot(jump.spot, document);
        if (at && isTall(at, jump.spot!, document) && !inPlace(at, jump.spot!, document)) timer = later(end, SPOT_WAIT_MS - SPOT_FLASH_MS);
        else end();
      }, SPOT_FLASH_MS);
      if (!el || !jump.spot) {
        if (!jump.spot) return;
        this.dock.lostSpot.set(jump.topicId);
        goNear(jump.spot, document);
        return;
      }
      if (!inPlace(el, jump.spot, document, clear(jump))) bringIntoPlace(el, jump.spot, document, clear(jump));
      this.flashing.set(jump.spot);
      hold = true;
      for (const ev of USER_EVENTS) window.addEventListener(ev, letGo, { passive: true });
    };
    effect(() => {
      const jump = this.dock.arrivedJump();
      this.tick();
      untracked(() => {
        if (jump !== active) {
          reset();
          active = jump;
          if (jump) timer = later(() => settle(jump, locateSpot(jump.spot, document)), jump.spot ? SPOT_WAIT_MS : 0);
          if (jump?.spot) {
            this.looking.set(jump.topicId);
            patience = later(() => this.looking.set(null), SPOT_PATIENCE_MS);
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
  }
}
