import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, NgZone, afterNextRender, afterRenderEffect, computed, effect, inject, input, signal, untracked, viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ViewportModeService } from '../../core/viewport-mode';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScDialogDirective } from '../../shared/dialog/sc-dialog.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { FeedbackDockService } from './feedback-dock.service';
import { PanelIconComponent } from './panel-icons.component';
import type { PanelTopic } from './panel-topics';
import { BubblePlacement, placeBubble, rectOf } from './pin-placement';
import type { Box } from './spot-jump';
import { TopicCardComponent } from './topic-card.component';

/** Air between the bubble and the dock on a phone. */
const SHEET_GAP = 8;

/**
 * The bubble of a filed topic at its pin (#554): what the panel's card says and asks, beside the place it is about.
 * Opened by the way to the spot („Hingehen“) or by a click on a pin of the pins view.
 *
 * Desktop: beside the spot like the bubble of a new topic; a spot that fills the view leaves no room beside it, there
 * the bubble hangs on the pin. Phone: a sheet on the dock, the spot is scrolled above it. It stays open while the
 * reader tries the page out, only its ✕, Escape, its pin or another view closes it.
 */
@Component({
  selector: 'sc-topic-bubble',
  imports: [TranslatePipe, ScActionDirective, ScDialogDirective, ScTooltipDirective, PanelIconComponent, TopicCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let close = 'feedbackDock.bubble.close' | translate;
    @let card = 'feedbackDock.panel.toCard' | translate;
    <section #box class="bub" animate.enter="bub-in" [class.sheet]="phone()" [class.above]="place()?.side === 'above'" [class.over]="place()?.side === 'over'"
             [class.unplaced]="!phone() && !place()" role="dialog" aria-modal="false" [attr.aria-label]="topic().title || ('feedbackDock.pin.untitled' | translate)"
             scDialog [scDialogModal]="false" scDialogInitialFocus="container" (scDialogEscape)="dock.closeSpot()"
             [style.top.px]="phone() ? null : place()?.top" [style.left.px]="phone() ? null : place()?.left" [style.bottom.px]="phone() ? bottom() : null"
             [style.max-height.px]="phone() ? null : place()?.maxHeight" [style.--tail-x]="(place()?.tailX ?? 40) + 'px'">
      <div #scroll class="scroll"><sc-topic-card [topic]="topic()" [atSpot]="true" /></div>
      <div class="tools">
        <button type="button" scAction tier="tertiary" (click)="toCard()" [attr.aria-label]="card" [scTooltip]="card" scTooltipTier="label"><sc-panel-icon name="list" /></button>
        <button type="button" scAction tier="tertiary" (click)="dock.closeSpot()" [attr.aria-label]="close" [scTooltip]="close" scTooltipTier="label">
          <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
    </section>
  `,
  styles: [`
    /* ds-new: the "spot bubble" of a new topic (feedback-bubble.component.ts) for a filed one, same frame and tail. */
    .bub { position: fixed; z-index: 1380; width: 392px; max-width: calc(100vw - 16px); box-sizing: border-box; display: flex; flex-direction: column;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1)); border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); border-radius: 8px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-glow); transform-origin: var(--tail-x) 0; }
    .bub.above { transform-origin: var(--tail-x) 100%; }
    .bub-in { animation: bub-in 240ms cubic-bezier(0.22, 1, 0.36, 1); }
    @keyframes bub-in { from { opacity: 0; transform: scale(0.94); } }
    .bub::before { content: ''; position: absolute; top: -7px; left: calc(var(--tail-x) - 6px); width: 12px; height: 12px; background: var(--sc-bg-2);
      border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); border-width: 1px 0 0 1px; transform: rotate(45deg); }
    .bub.above::before { top: auto; bottom: -7px; transform: rotate(225deg); background: var(--sc-bg-1); }
    .bub:is(.over, .sheet)::before { display: none; }
    /* Measured for one frame: invisible, but it takes the focus. */
    .bub.unplaced { opacity: 0; pointer-events: none; }
    .bub:focus { outline: none; }
    .bub:focus-visible { box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-focus-ring); }
    .scroll { flex: 0 1 auto; min-height: 0; overflow: auto; scrollbar-width: thin; border-radius: 8px; }
    .tools { position: absolute; top: 8px; right: 8px; display: flex; }
    .tools .sc-action { width: 32px; height: 32px; min-width: 0; min-height: 0; } /* ds-ok: level with the meta line of the card */
    .bub.sheet { left: 12px; right: 12px; width: auto; max-width: none; max-height: 50vh; max-height: 50dvh; }
    @media (pointer: coarse) { .tools { top: 0; right: 0; } .tools .sc-action { width: 40px; height: 48px; } }
    @media (prefers-reduced-motion: reduce) { .bub-in { animation: none; } }
  `],
})
export class TopicBubbleComponent {
  protected readonly dock = inject(FeedbackDockService);
  protected readonly phone = inject(ViewportModeService).phone;

  readonly topic = input.required<PanelTopic>();
  /** The visible part of the spot; null = none of it is in view, or it is gone. */
  readonly spot = input<Box | null>(null);
  /** The topic's pin; null = it hangs in the strip at the page top. */
  readonly pin = input<Box | null>(null);

  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly scroll = viewChild.required<ElementRef<HTMLElement>>('scroll');
  private readonly card = viewChild.required(TopicCardComponent);
  /** Bumped when the bubble's content or the dock changes size, or the window does. */
  private readonly tick = signal(0);
  protected readonly place = signal<BubblePlacement | null>(null);
  protected readonly bottom = signal(0);
  private readonly topicId = computed(() => this.topic().id);

  constructor() {
    const bump = () => this.tick.update((n) => n + 1);
    const grow = typeof ResizeObserver === 'function' ? new ResizeObserver(bump) : null;
    afterNextRender(() => {
      grow?.observe(this.scroll().nativeElement.firstElementChild!);
      const dock = document.querySelector('sc-feedback-dock .wrap');
      if (dock) grow?.observe(dock);
    });
    inject(NgZone).runOutsideAngular(() => window.addEventListener('resize', bump, { passive: true }));
    inject(DestroyRef).onDestroy(() => {
      grow?.disconnect();
      window.removeEventListener('resize', bump);
    });

    // Another pin while the bubble is open: the focus comes along, so Escape closes it.
    const injector = inject(Injector);
    let shown: string | null = null;
    effect(() => {
      const id = this.topicId();
      if (shown && shown !== id) untracked(() => afterNextRender(() => this.box().nativeElement.focus({ preventScroll: true }), { injector }));
      shown = id;
    });

    afterRenderEffect(() => {
      this.tick();
      this.topic();
      const spot = this.spot();
      const pin = this.pin();
      const top = this.dockTop();
      if (this.phone()) this.bottom.set(Math.round(window.innerHeight - top + SHEET_GAP));
      else this.place.set(this.measure(spot, pin, top));
    });
  }

  /** The card of the panel takes over: the picture large, the next cards. */
  protected toCard(): void {
    this.card().handOver();
    this.dock.openTopic(this.topicId());
  }

  private measure(spot: Box | null, pin: Box | null, dockTop: number): BubblePlacement {
    const el = this.box().nativeElement;
    const size = { w: el.offsetWidth, h: this.scroll().nativeElement.scrollHeight + 2 };
    const vp = { w: document.documentElement.clientWidth, h: dockTop };
    const beside = spot && placeBubble(spot, size, vp);
    if (beside && beside.side !== 'over') return beside;
    const strip = document.querySelector('sc-feedback-pins-layer .top');
    return placeBubble(pin ?? (strip ? rectOf(strip) : { x: vp.w / 2 - 1, y: 72, w: 2, h: 2 }), size, vp);
  }

  /** The bubble stays above the dock, its filter line included. */
  private dockTop(): number {
    const top = document.querySelector('sc-feedback-dock .wrap')?.getBoundingClientRect().top ?? 0;
    return top > 0 ? Math.min(top, window.innerHeight) : window.innerHeight;
  }
}
