import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDialogDirective } from '../dialog/sc-dialog.directive';
import { OverlayNeighbour } from '../overlay-frame/overlay-frame.component';
import { ScActionDirective } from '../action/sc-action.directive';
import { ScTooltipDirective } from '../tooltip/sc-tooltip.directive';
import { isBesideFrame } from '../popup/sc-popup.component';
import { isPlainLeftClick } from '../../core/modified-click.util';
import { isFeedbackUi } from '../../core/feedback-press.util';

/** What the lightbox shows - the same shape for the routed item and the starscape wall. */
export interface LightboxImage {
  readonly title: string | null;
  readonly sourceUrl: string;
  /** Phone-sized stand-in for the original (<= 900 px wide screens). */
  readonly previewUrl: string;
  /** Full-resolution file behind "open original" and "download"; default = `sourceUrl`. */
  readonly originalUrl?: string | null;
  /** Source article (RSI permalink); a generated image (the star-map wallpaper) has none. */
  readonly articleUrl?: string | null;
  /** File name for the download link (blob URLs of generated images); default = the browser's choice. */
  readonly downloadName?: string | null;
}

/** Wider than this the picture is zoomed to fill the stage; narrower ones get the mirrored blur. */
const WIDE_RATIO = 1.5;

/**
 * ONE image popup for the Verse gallery, the gallery detail route and the
 * Starscape page: the picture is the focus, every control fades in on hover /
 * keyboard focus (always visible on touch devices, which have no hover).
 *
 * - top bar (one full-width shade): title left; right the caller's `[lbTools]` actions (upvote),
 *   open original (real anchor), full screen, close
 * - bottom left: download original, view on RSI (real anchors), then the caller's other projected
 *   actions (share) in the same row
 * - a plain left click on the scrim beside the picture closes it (past SC_POPUP_BESIDE_MARGIN)
 * - left / right edge: previous / next (real anchors to the routed item, they
 *   REPLACE the history entry so the stack does not grow per image); the arrow
 *   keys do the same, in full screen too; with `pager` they are buttons that emit `step` instead
 *   (pictures without a route of their own, #544)
 * - the stage is a fixed 16:9 box: widescreen art is zoomed to fit, portrait
 *   art sits on a mirrored, blurred copy of itself
 * - full screen = the Fullscreen API (a page cannot press F11); only the image
 *   and the hover controls stay, Esc / F11 end it.
 *
 * `overlay=false` renders the same stage inline in the page frame (direct load).
 */
@Component({
  selector: 'sc-lightbox',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, ScDialogDirective, ScActionDirective, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (overlay()) {
      <!-- An info window without input: a plain left click beside the picture closes it, past the
           SC_POPUP_BESIDE_MARGIN near-miss margin, as on every closeBeside popup (admin feedback #495).
           The zoom-out cursor shows only where that click closes. -->
      <div class="root overlay" #root [class.beside]="beside()"
           (pointermove)="onScrimMove($event)" (pointerleave)="beside.set(false)"
           (pointerdown)="onScrimDown($event)" (click)="onScrimClick($event)">
        <div class="stage" role="dialog" aria-modal="true" scDialog scDialogInitialFocus="container"
             (scDialogEscape)="closed.emit()" [attr.aria-label]="image().title || ('overlay.gallery.image' | translate)">
          <ng-container *ngTemplateOutlet="inner" />
        </div>
      </div>
    } @else {
      <div class="root page" #root>
        <div class="stage"><ng-container *ngTemplateOutlet="inner" /></div>
      </div>
    }
    <ng-template #inner>
      <img class="mirror" [src]="image().previewUrl" alt="" aria-hidden="true" />
      <picture>
        <source media="(max-width: 900px)" [srcset]="image().previewUrl" />
        <img class="pic" [class.wide]="wide()" [src]="image().sourceUrl" [alt]="image().title ?? ''"
             (load)="onLoad($event)" />
      </picture>

      @if (prev(); as p) {
        <a class="edge l ctl" [routerLink]="p.commands" [replaceUrl]="true" [attr.aria-label]="'overlay.prev' | translate"
           [scTooltip]="'overlay.prev' | translate" scTooltipTier="label"><span class="chev">‹</span></a>
      }
      @if (next(); as n) {
        <a class="edge r ctl" [routerLink]="n.commands" [replaceUrl]="true" [attr.aria-label]="'overlay.next' | translate"
           [scTooltip]="'overlay.next' | translate" scTooltipTier="label"><span class="chev">›</span></a>
      }

      @if (pager()) {
        <button type="button" class="edge l ctl" (click)="step.emit(-1)" [attr.aria-label]="'feedbackAttachments.prev' | translate"
                [scTooltip]="'feedbackAttachments.prev' | translate" scTooltipTier="label"><span class="chev">‹</span></button>
        <button type="button" class="edge r ctl" (click)="step.emit(1)" [attr.aria-label]="'feedbackAttachments.next' | translate"
                [scTooltip]="'feedbackAttachments.next' | translate" scTooltipTier="label"><span class="chev">›</span></button>
      }

      <!-- ONE top bar across the full width: title left, the tool group right. Its shade spans the
           whole row, so no dark band stops short of the buttons (#509). -->
      <div class="top ctl">
        <p class="ttl">{{ image().title }}</p>
        <div class="tools">
          <!-- The caller's own top-right actions (the upvote) lead the tool group, as in every popup's header (#509). -->
          <ng-content select="[lbTools]" />
          <a class="ib" [href]="image().originalUrl || image().sourceUrl" target="_blank" rel="noopener noreferrer"
             [attr.aria-label]="'overlay.openOriginal' | translate" [scTooltip]="'overlay.openOriginal' | translate" scTooltipTier="label">↗</a>
          @if (canFullscreen) {
            <button type="button" class="ib" (click)="toggleFullscreen()"
                    [attr.aria-label]="(fullscreen() ? 'overlay.exitFullscreen' : 'overlay.fullscreen') | translate"
                    [scTooltip]="(fullscreen() ? 'overlay.exitFullscreen' : 'overlay.fullscreen') | translate" scTooltipTier="label">
              {{ fullscreen() ? '⤡' : '⤢' }}
            </button>
          }
          @if (overlay()) {
            <button type="button" scAction tier="tertiary" class="lb-x" (click)="closed.emit()" [attr.aria-label]="'overlay.close' | translate"
                    [scTooltip]="'overlay.close' | translate" scTooltipTier="label">
              <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          }
        </div>
      </div>

      <div class="acts ctl">
        <a class="ab" [href]="image().originalUrl || image().sourceUrl" target="_blank" rel="noopener noreferrer" [attr.download]="image().downloadName ?? ''">{{ 'overlay.gallery.download' | translate }}</a>
        @if (image().articleUrl; as art) {
          <a class="ab" [href]="art" target="_blank" rel="noopener noreferrer">{{ 'overlay.gallery.article' | translate }} ↗</a>
        }
        <!-- The caller's further actions (share) ride the same row: the bottom-right corner is
             where the phone lane and the feedback launcher float (#495). -->
        <ng-content />
      </div>
    </ng-template>
  `,
  styles: [`
    :host { display: block; }
    .root.overlay {
      position: fixed; inset: 0; z-index: 1200; display: grid; place-items: center;
      padding: max(12px, env(safe-area-inset-top)) calc(max(12px, env(safe-area-inset-right)) + var(--sc-span-r, 0px)) max(12px, env(safe-area-inset-bottom)) calc(max(12px, env(safe-area-inset-left)) + var(--sc-span-l, 0px));
      background: var(--sc-scrim); /* Sonderform: scrim + ✕ are the popup scaffold's */
    }
    .root.overlay.beside { cursor: zoom-out; }
    .lb-x { color: var(--sc-fg-0); background: rgba(0, 0, 0, 0.55); }
    .stage {
      position: relative; overflow: hidden; cursor: default; isolation: isolate;
      /* overlay-size: exception — the image drives the size (16:9 stage, centred) */
      width: min(100%, 1480px, calc(88vh * 16 / 9)); width: min(100%, 1480px, calc(88dvh * 16 / 9)); /* overlay-size: exception — the image drives the size */
      aspect-ratio: 16 / 9; border-radius: 12px; background: var(--sc-bg-0);
      border: 1px solid var(--sc-border);
    }
    .stage:focus { outline: none; }
    .root.page .stage { width: 100%; }
    .root:fullscreen { display: grid; place-items: center; background: #000; padding: 0; }
    /* 100%, not 100vw: vw counts the document scrollbar gutter, which is not part of the fullscreen box. */
    .root:fullscreen .stage { width: 100%; height: 100%; aspect-ratio: auto; border: 0; border-radius: 0; }
    .root:fullscreen.overlay { cursor: default; }

    .mirror {
      position: absolute; inset: -8%; width: 116%; height: 116%; object-fit: cover; z-index: 0;
      filter: blur(28px) saturate(1.2) brightness(0.7); pointer-events: none;
    }
    picture { display: contents; }
    .pic { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; z-index: 1; }
    .pic.wide { object-fit: cover; }

    /* Every control rides one layer: hidden until the stage is hovered or holds
       keyboard focus; touch devices have no hover, so there they stay visible. */
    .ctl { position: absolute; z-index: 2; opacity: 0; transition: opacity 160ms ease; }
    .stage:hover .ctl, .stage:focus-within .ctl, .stage:focus .ctl { opacity: 1; }
    @media (hover: none) { .ctl { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .ctl { transition: none; } }

    /* One shade for the whole top row, edge to edge (#509); taller than the row so it fades out softly. */
    .top {
      top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 12px; padding: 10px 10px 32px 16px;
      background: linear-gradient(to bottom, rgba(0, 0, 0, 0.6), rgba(0, 0, 0, 0.28) 55%, transparent);
      pointer-events: none;
    }
    .ttl {
      flex: 1 1 auto; min-width: 0; margin: 0; font-size: 0.95rem; font-weight: 600; color: #fff;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .tools { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; pointer-events: auto; }
    .ib {
      display: inline-grid; place-items: center; min-width: 36px; min-height: max(36px, var(--sc-tap-min, 0px)); border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.22); background: rgba(0, 0, 0, 0.72); color: #fff;
      font: inherit; font-size: 1rem; line-height: 1; text-decoration: none; cursor: pointer;
    }
    .ib:hover, .ib:focus-visible, .ab:hover, .ab:focus-visible { border-color: var(--sc-accent); color: var(--sc-accent); text-decoration: none; }
    .acts { left: 12px; bottom: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; max-width: calc(100% - 24px); }
    .ab {
      padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.22); background: rgba(0, 0, 0, 0.75);
      color: #fff; font-size: max(0.82rem, var(--sc-fs-floor, 0px)); text-decoration: none; text-transform: uppercase; letter-spacing: 0.05em;
    }

    /* A full-height strip is the click target, the chevron only its visible part. */
    .edge {
      top: 0; bottom: 0; width: 16%; max-width: 160px; display: flex; align-items: center; color: #fff; text-decoration: none;
      height: 100%; padding: 0; border: 0; font: inherit; cursor: pointer;
    }
    .edge.l { left: 0; justify-content: flex-start; padding-left: 12px; background: linear-gradient(to right, rgba(0, 0, 0, 0.35), transparent); }
    .edge.r { right: 0; justify-content: flex-end; padding-right: 12px; background: linear-gradient(to left, rgba(0, 0, 0, 0.35), transparent); }
    .chev { font-size: 2.6rem; line-height: 1; text-shadow: 0 1px 8px rgba(0, 0, 0, 0.7); }
    .edge:hover .chev, .edge:focus-visible .chev { color: var(--sc-accent); }
    .edge:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
    @media (max-width: 720px) {
      .stage { border-radius: 8px; }
      .edge { width: 22%; }
      .ab { padding: 6px 10px; }
    }
  `],
})
export class LightboxComponent implements OnDestroy {
  private readonly router = inject(Router);

  readonly image = input.required<LightboxImage>();
  readonly prev = input<OverlayNeighbour | null>(null);
  readonly next = input<OverlayNeighbour | null>(null);
  /** Previous / next as buttons for pictures without a route: they and the arrow keys emit `step`. */
  readonly pager = input(false);
  readonly step = output<-1 | 1>();
  /** true: fixed takeover over the page; false: inline stage in the page frame. */
  readonly overlay = input(true);
  readonly closed = output<void>();

  protected readonly wide = signal(false);
  protected readonly fullscreen = signal(false);
  /** The pointer is on the scrim past the near-miss margin: a click there closes (zoom-out cursor). */
  protected readonly beside = signal(false);
  /** The press of the current click landed beside the picture: only then may its click close. */
  private pressedBeside = false;
  protected readonly canFullscreen = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  private readonly root = viewChild<ElementRef<HTMLElement>>('root');
  private gutterReleased = false;


  protected onScrimMove(ev: PointerEvent): void {
    const on = ev.pointerType === 'mouse' && this.isBeside(ev);
    if (on !== this.beside()) this.beside.set(on);
  }

  protected onScrimDown(ev: PointerEvent): void {
    this.pressedBeside = isPlainLeftClick(ev) && this.isBeside(ev);
  }

  protected onScrimClick(ev: MouseEvent): void {
    const pressed = this.pressedBeside;
    this.pressedBeside = false;
    if (pressed && isPlainLeftClick(ev) && this.isBeside(ev)) this.closed.emit();
  }

  /** On the scrim itself (never the stage or a nested layer), past SC_POPUP_BESIDE_MARGIN; never in full screen. */
  private isBeside(ev: MouseEvent): boolean {
    const root = this.root()?.nativeElement;
    if (!root || ev.target !== root || this.fullscreen()) return false;
    const stage = root.querySelector<HTMLElement>(':scope > .stage');
    return !!stage && isBesideFrame(stage.getBoundingClientRect(), ev.clientX, ev.clientY);
  }

  protected onLoad(ev: Event): void {
    const img = ev.target as HTMLImageElement;
    this.wide.set(img.naturalHeight > 0 && img.naturalWidth / img.naturalHeight >= WIDE_RATIO);
  }

  protected toggleFullscreen(): void {
    const el = this.root()?.nativeElement;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  }

  @HostListener('document:fullscreenchange')
  protected onFullscreenChange(): void {
    if (typeof document === 'undefined') return;
    const on = document.fullscreenElement === this.root()?.nativeElement;
    this.fullscreen.set(on);
    this.releaseGutter(on);
  }

  /**
   * The outermost right pixel column in full screen (batch note #2: „ganz rechts an den Außenrand …
   * dann kann man nicht klicken“). The document reserves its scrollbar space for good
   * (`html { scrollbar-gutter: stable }`, styles.scss), and that gutter stays reserved while an
   * element is in full screen: the fullscreen box ends a gutter short of the screen edge, and a
   * click there lands on the document's scrollbar strip, not on the "next" edge. The left edge has
   * no gutter, which is why it always worked. While the picture is in full screen the document has
   * nothing to scroll anyway, so its gutter and overflow are released and restored on the way out.
   */
  private releaseGutter(on: boolean): void {
    const html = document.documentElement;
    if (on && !this.gutterReleased) {
      this.gutterReleased = true;
      html.style.setProperty('scrollbar-gutter', 'auto');
      html.style.setProperty('overflow', 'hidden');
    } else if (!on && this.gutterReleased) {
      this.gutterReleased = false;
      html.style.removeProperty('scrollbar-gutter');
      html.style.removeProperty('overflow');
    }
  }

  ngOnDestroy(): void {
    if (typeof document !== 'undefined') this.releaseGutter(false);
  }

  /** ←/→ walk the neighbours (replacing the history entry), also in full screen. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(ev: KeyboardEvent): void {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
    const t = ev.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    // The feedback dock stays usable over the picture (#496): its own arrow keys never flip the image.
    if (isFeedbackUi(t)) return;
    if (this.pager() && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      ev.preventDefault();
      this.step.emit(ev.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    const n = ev.key === 'ArrowLeft' ? this.prev() : ev.key === 'ArrowRight' ? this.next() : null;
    if (!n) return;
    ev.preventDefault();
    void this.router.navigate([...n.commands], { replaceUrl: true });
  }
}
