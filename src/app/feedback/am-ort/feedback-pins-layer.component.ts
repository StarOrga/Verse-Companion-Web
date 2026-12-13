import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { DockPin, DockPinTone, pinTone } from './dock-pins';
import { FeedbackDockService } from './feedback-dock.service';
import { pinPoint, pinSize, pinViewport, placePin, rectOf } from './pin-placement';

interface AnchoredPin {
  pin: DockPin;
  tone: DockPinTone;
  n: number;
  el: Element;
  x: number;
  y: number;
}

interface TopPin {
  pin: DockPin;
  tone: DockPinTone;
  n: number;
  reason: 'gone' | 'none';
}

/**
 * The pins on the page (A7, A8, A9) — drawn only while the dock is open.
 *
 * An anchored pin sits on its element's top-right corner and follows it on
 * scroll and resize (fixed positioning, re-measured once per frame while
 * something moves). A pin whose element is not on the page any more moves into
 * the strip at the page top with „Stelle nicht mehr da“ (r2-gone = top).
 */
@Component({
  selector: 'sc-feedback-pins-layer',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      @for (a of anchored(); track a.pin.id) {
        <button type="button" class="pin" [class]="'pin t-' + a.tone"
                [style.left.px]="a.x" [style.top.px]="a.y"
                [attr.aria-label]="('feedbackDock.status.' + a.pin.state | translate) + ': ' + (a.pin.title || ('feedbackDock.pin.untitled' | translate))"
                [scTooltip]="a.pin.title || ('feedbackDock.pin.untitled' | translate)"
                (click)="pinOpen.emit({ pin: a.pin, anchor: a.el })">
          <ng-container *ngTemplateOutlet="glyph; context: { $implicit: a }" />
        </button>
      }
      @if (top().length) {
        <div class="top" role="group" [attr.aria-label]="'feedbackDock.pin.topGroup' | translate">
          @for (t of top(); track t.pin.id) {
            <button type="button" class="gone" (click)="pinOpen.emit({ pin: t.pin, anchor: null })">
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

    <ng-template #glyph let-p>
      @if (p.tone === 'draft') {
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 4V5z"/><path d="M8.5 9.5h7M8.5 12.5h4"/></svg>
      } @else if (p.pin.state === 'waiting') {
        !
      } @else {
        {{ p.n }}
      }
    </ng-template>
  `,
  styles: [`
    /* ds-new: feedback pin — pin-drop shape (radius 50% 50% 50% 2px), 28px, StarUI candidate "feedback pin". */
    .pin { position: fixed; z-index: 1350; display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0;
      border: 0; border-radius: 50% 50% 50% 2px; background: var(--sc-accent); color: var(--sc-bg-0);
      font: 700 max(0.8rem, var(--sc-fs-floor)) / 1 var(--sc-font-body); cursor: pointer;
      box-shadow: 0 0 0 2px var(--sc-bg-0), 0 6px 14px rgba(0, 0, 0, 0.5); transition: transform 120ms ease-out; }
    .pin:hover { transform: translateY(-1px) scale(1.06); }
    .pin:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sc-bg-0), var(--sc-focus-ring); }
    .pin.t-warning { background: var(--sc-warning); }
    .pin.t-hot { background: var(--sc-accent-hot); color: var(--sc-fg-0); }
    .pin.t-muted { background: var(--sc-fg-2); }
    .pin.t-accent { background: var(--sc-accent); }
    /* Entwurf = speech bubble (A8): dashed outline, the bubble glyph. */
    .pin.t-draft { width: 34px; height: 30px; border: 1.5px dashed var(--sc-accent); border-radius: 8px 8px 8px 2px;
      background: var(--sc-bg-1); color: var(--sc-accent); }
    .pin svg { width: 17px; height: 17px; }
    .pin.static { position: static; width: 24px; height: 24px; box-shadow: none; flex: none; }
    .pin.static.t-draft { width: 28px; height: 24px; }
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
    @media (prefers-reduced-motion: reduce) { .pin { transition: none; } }
  `],
})
export class FeedbackPinsLayerComponent {
  private readonly dock = inject(FeedbackDockService);

  /** A pin was opened: the dock decides between its own bubble and the admin slot. */
  readonly pinOpen = output<{ pin: DockPin; anchor: Element | null }>();

  readonly visible = this.dock.pinsVisible;
  /** Bumped on scroll / resize / DOM change: every placement is re-read from it. */
  private readonly tick = signal(0);

  private readonly placed = computed(() => {
    this.tick();
    const anchored: AnchoredPin[] = [];
    const top: TopPin[] = [];
    if (!this.visible()) return { anchored, top };
    // Without the scrollbar, and at each pin's own size: nothing of a pin is cut off (#468).
    const vp = pinViewport(document);
    this.dock.pagePins().forEach((pin, i) => {
      const tone = pinTone(pin.state);
      const n = i + 1;
      const where = placePin(pin.spot, document);
      if (where.kind === 'top') {
        top.push({ pin, tone, n, reason: where.reason });
        return;
      }
      const p = pinPoint(rectOf(where.el), vp, pinSize(tone === 'draft'));
      if (p.visible) anchored.push({ pin, tone, n, el: where.el, x: p.x, y: p.y });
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
    effect(() => {
      if (!this.visible()) return stop();
      untracked(() => {
        window.addEventListener('scroll', bump, { capture: true, passive: true });
        window.addEventListener('resize', bump, { passive: true });
        // A page that renders late (lazy data) brings the element back: re-place then.
        observer = new MutationObserver(bump);
        const main = document.querySelector('main') ?? document.body;
        observer.observe(main, { childList: true, subtree: true });
        bump();
      });
    });
    inject(DestroyRef).onDestroy(() => {
      stop();
      if (frame) cancelAnimationFrame(frame);
    });

    // „Zur Stelle ↗“ / „Weiterschreiben ↗“: open the pin once its page shows it.
    effect(() => {
      const id = this.dock.pendingOpen();
      if (!id) return;
      const hit = this.anchored().find((a) => a.pin.id === id) ?? null;
      const atTop = this.top().find((t) => t.pin.id === id) ?? null;
      if (!hit && !atTop) return;
      untracked(() => {
        this.dock.pendingOpen.set(null);
        this.pinOpen.emit({ pin: (hit ?? atTop)!.pin, anchor: hit?.el ?? null });
      });
    });
  }
}
