import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FeedbackAttachmentSignerService } from '../feedback-attachment-signer.service';
import type { FeedbackSpot } from '../feedback-context';
import { DockPinTone } from './dock-pins';
import { PanelIconComponent } from './panel-icons.component';
import { fitPicture } from './panel-topics';

interface Size {
  w: number;
  h: number;
}

/**
 * A topic's picture in the feedback panel, cut to the reported spot with the topic's drop on it
 * (or a frame around it). With a `before` picture it is the Vorher / Jetzt live comparison: both
 * lie on top of each other and the reader drags the cut (or moves it with the arrow keys).
 *
 * The pictures are decoration of the card beside them, whose text says the same; only the
 * comparison's cut is a control (a slider).
 */
@Component({
  selector: 'sc-topic-picture',
  imports: [TranslatePipe, PanelIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-none]': '!shown()', '[class.is-drag]': 'dragging()', '[style.--cut]': "cut() + '%'" },
  template: `
    @if (url(); as src) {
      <img [src]="src" alt="" [class.is-on]="!!fit()" [style]="box()" (load)="size.set(natural($event))" (error)="broken.set(true)" />
      @if (beforeUrl(); as b) {
        <span class="was"><img [src]="b" alt="" [class.is-on]="!!beforeFit()" [style]="beforeBox()" (load)="beforeSize.set(natural($event))" /></span>
      }
      @if (fit()?.mark; as m) {
        @if (beforeUrl() || mark() === 'ring') {
          <span class="ring" [class.is-ask]="mark() === 'ring'" [style.left.px]="m.x - 4" [style.top.px]="m.y - 4" [style.width.px]="m.w + 8" [style.height.px]="m.h + 8"></span>
        } @else if (mark() === 'drop') {
          <span class="drop" [class]="'drop t-' + tone()" [style.left.px]="m.x + m.w / 2" [style.top.px]="m.y + m.h / 2"></span>
        }
      }
      @if (beforeUrl()) {
        <span class="line"><b><sc-panel-icon name="swap" /></b></span>
        <em class="tag is-b">{{ 'adminFeedback.amOrt.before' | translate }}</em>
        <em class="tag is-a">{{ 'adminFeedback.amOrt.after' | translate }}</em>
        <span class="grip" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100" aria-orientation="horizontal"
              [attr.aria-valuenow]="cut()" [attr.aria-label]="'adminFeedback.amOrt.compare' | translate"
              [attr.aria-valuetext]="'adminFeedback.amOrt.compareValue' | translate: { n: cut() }"
              (pointerdown)="press($event)" (pointermove)="drag($event)" (pointerup)="release($event)" (pointercancel)="release($event)"
              (lostpointercapture)="dragging.set(false)" (keydown)="key($event)"></span>
      }
    } @else {
      <sc-panel-icon name="bubble" />
      @if (caption()) { <span class="cap">{{ missingKey() | translate }}</span> }
    }
  `,
  styles: [`
    /* ds-new: picture cut to a reported spot, with the pin on it; with two pictures a before/after wipe. StarUI candidate "spot picture". */
    :host { position: relative; display: block; overflow: hidden; background: var(--sc-bg-0); }
    :host(.is-none) { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--sc-fg-2); --icon: 28px; --icon-stroke: 1.4; }
    .cap { max-width: 44ch; padding: 0 16px; font-size: max(13px, var(--sc-fs-floor)); text-align: center; text-wrap: balance; }
    img { position: absolute; max-width: none; opacity: 0; transition: opacity 0.2s ease; }
    img.is-on { opacity: 1; }
    .was { position: absolute; inset: 0; clip-path: inset(0 calc(100% - var(--cut)) 0 0); background: var(--sc-bg-0); transition: clip-path 0.42s var(--sc-dock-ease); }
    .was img { filter: saturate(0.7); }
    .ring { position: absolute; box-sizing: border-box; border: 2px solid color-mix(in srgb, var(--sc-fg-0) 50%, transparent); border-radius: 8px; pointer-events: none; }
    .ring.is-ask { border-color: var(--sc-warning); }
    .drop { position: absolute; width: 16px; height: 16px; margin-top: -16px; border-radius: 50% 50% 50% 2px; background: var(--sc-fg-2);
      box-shadow: 0 0 0 2px var(--sc-bg-0), 0 4px 10px rgba(0, 0, 0, 0.5); pointer-events: none; }
    .t-accent { background: var(--sc-accent); }
    .t-hot { background: var(--sc-accent-hot); }
    .t-warning { background: var(--sc-warning); }
    .line { position: absolute; top: 0; bottom: 0; left: var(--cut); width: 2px; margin-left: -1px; background: var(--sc-fg-0); pointer-events: none; transition: left 0.42s var(--sc-dock-ease); }
    .line b { position: absolute; left: 50%; top: 50%; display: grid; place-items: center; width: 32px; height: 32px; margin: -16px; border-radius: 50%; background: var(--sc-fg-0); color: var(--sc-bg-0); }
    /* The cut moves only under a pressed pointer or the arrow keys; hovering leaves it where it is (#483). */
    .grip { position: absolute; inset: 0; cursor: ew-resize; touch-action: pan-y; }
    .grip:focus-visible { outline: none; }
    :host(:has(.grip:focus-visible)) .line b { box-shadow: var(--sc-focus-ring); }
    .tag { position: absolute; bottom: 12px; padding: 4px 8px; border-radius: 4px; background: color-mix(in srgb, var(--sc-bg-0) 88%, transparent); color: var(--sc-fg-1);
      font: 500 max(13px, var(--sc-fs-floor)) / 1.2 var(--sc-font-body); font-style: normal; pointer-events: none; }
    .tag.is-b { left: 12px; }
    .tag.is-a { right: 12px; color: var(--sc-accent); }
    /* While dragged the cut follows the pointer at once; the ease is only for the rest position and the keys. */
    :host(.is-drag) .was, :host(.is-drag) .line { transition: none; }
    @media (prefers-reduced-motion: reduce) { img, .was, .line { transition: none; } }
  `],
})
export class TopicPictureComponent {
  private readonly signer = inject(FeedbackAttachmentSignerService);

  readonly image = input<string | null>(null);
  readonly before = input<string | null>(null);
  /** The reported spot; null = the picture fills its frame from the top. */
  /** The routine corrected the topic's place (#561): without a spot it still was not filed without one. */
  readonly corrected = input(false);
  readonly spot = input<FeedbackSpot | null>(null);
  readonly tone = input<DockPinTone>('muted');
  readonly mark = input<'drop' | 'ring' | 'none'>('drop');
  /** How close the cut may go, as a multiple of the size that just fills the frame. */
  readonly zoom = input(1);
  /** Height (px) of the frame's top part that stays in view; null = the whole frame (#516). */
  readonly room = input<number | null>(null);
  /** The picture is the author's own cut: show all of it instead of filling the frame (#530). */
  readonly whole = input(false);
  /** Say why there is no picture (a review without shots). */
  readonly caption = input(false);

  readonly size = linkedSignal<string | null, Size | null>({ source: this.image, computation: () => null });
  readonly beforeSize = linkedSignal<string | null, Size | null>({ source: this.before, computation: () => null });
  readonly broken = linkedSignal<string | null, boolean>({ source: this.image, computation: () => false });
  private readonly frame = signal<Size>({ w: 0, h: 0 });
  /** Where the reader put the cut (percent from the left); null = the rest position by the spot. */
  readonly placed = linkedSignal<string | null, number | null>({ source: this.image, computation: () => null });
  readonly dragging = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly url = computed(() => {
    const ref = this.image();
    return ref && !this.broken() ? this.signer.urlFor(ref) : null;
  });
  readonly beforeUrl = computed(() => {
    const ref = this.before();
    return ref && this.url() ? this.signer.urlFor(ref) : null;
  });
  readonly shown = computed(() => !!this.url());
  readonly fit = computed(() => this.fitOf(this.size()));
  /** The before picture lies exactly under the after one when both show the same view. */
  readonly beforeFit = computed(() => this.fitOf(this.beforeSize()));
  readonly box = computed(() => boxStyle(this.fit()));
  readonly beforeBox = computed(() => boxStyle(this.beforeFit()));
  /** Where the cut rests: just left of the spot, so the changed place shows as it is now. */
  readonly cut = computed(() => {
    const placed = this.placed();
    if (placed !== null) return placed;
    const m = this.fit()?.mark;
    return m ? Math.round(Math.min(70, Math.max(20, ((m.x - 8) / this.frame().w) * 100))) : 50;
  });
  readonly missingKey = computed(() => {
    const ref = this.image();
    if (!ref) return this.spot() || this.corrected() ? 'adminFeedback.amOrt.noImages' : 'adminFeedback.amOrt.noImagesNoSpot';
    return this.broken() || this.signer.failed(ref) ? 'adminFeedback.amOrt.imageFailed' : 'adminFeedback.amOrt.imageLoading';
  });

  constructor() {
    const host = this.host;
    const read = () => {
      const next = { w: host.clientWidth, h: host.clientHeight };
      if (next.w !== this.frame().w || next.h !== this.frame().h) this.frame.set(next);
    };
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(read) : null;
    afterNextRender(() => {
      read();
      watch?.observe(host);
    });
    inject(DestroyRef).onDestroy(() => watch?.disconnect());
  }

  natural(ev: Event): Size {
    const img = ev.target as HTMLImageElement;
    return { w: img.naturalWidth, h: img.naturalHeight };
  }

  /** A press puts the cut under the pointer and holds the pointer until it lets go. */
  press(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    this.dragging.set(true);
    this.placeAt(ev.clientX);
    ev.preventDefault();
  }

  /** Only a held pointer moves the cut — a plain hover never does. */
  drag(ev: PointerEvent): void {
    if (this.dragging()) this.placeAt(ev.clientX);
  }

  release(ev: PointerEvent): void {
    if (!this.dragging()) return;
    this.dragging.set(false);
    const el = ev.currentTarget as Element;
    if (el.hasPointerCapture?.(ev.pointerId)) el.releasePointerCapture(ev.pointerId);
  }

  key(ev: KeyboardEvent): void {
    const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -25, PageUp: 25 }[ev.key];
    const next = step !== undefined ? this.cut() + step : ev.key === 'Home' ? 0 : ev.key === 'End' ? 100 : null;
    if (next === null) return;
    ev.preventDefault();
    this.placed.set(clampCut(next));
  }

  private placeAt(clientX: number): void {
    const r = this.host.getBoundingClientRect();
    if (r.width > 0) this.placed.set(clampCut(((clientX - r.left) / r.width) * 100));
  }

  private fitOf(size: Size | null) {
    const frame = this.frame();
    return size ? fitPicture(size, frame, this.spot(), this.zoom(), this.room() ?? frame.h, this.whole()) : null;
  }
}

function boxStyle(fit: { left: number; top: number; width: number; height: number } | null): string {
  return fit ? `left:${fit.left}px;top:${fit.top}px;width:${fit.width}px;height:${fit.height}px` : '';
}

function clampCut(pct: number): number {
  return Math.round(Math.min(100, Math.max(0, pct)));
}
