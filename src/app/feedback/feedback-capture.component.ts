import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, effect, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { RoleService } from '../auth/role.service';
import { followFullscreen } from '../core/fullscreen-follow';
import { FeedbackAreaService } from './feedback-area.service';
import { captureLine, inPage, isCaptureClick, meaningfulElement, nameOf, regionsFor, roleOf, spotFor } from './feedback-capture.util';
import { FeedbackPeekService } from './feedback-peek.service';
import { FeedbackSpotService } from './feedback-spot.service';

/** How long the captured element stays outlined, ms. */
export const CAPTURE_FLASH_MS = 1100;

/**
 * Admin click capture (feedback #243): Ctrl+Alt+click (#540; why this chord:
 * `isFeedbackChord`) anywhere on the page cancels the click, describes the
 * element ("<area> › Button „Name“") and puts that as the first line of the
 * feedback draft, opening the panel if it is shut. Nothing is armed for
 * anybody who is not an admin.
 *
 * With "Feedback am Ort" active (its dock sets `FeedbackSpotService.captureSink`)
 * the same gesture opens a bubble at the element instead — for the admin and
 * the collaborator the dock serves, since the old panel is hidden for both.
 *
 * Mounted once in the shell. The listeners sit on the document in the capture
 * phase so they run before the page's own handlers and routerLinks; the
 * outline is a fixed overlay (not a style on the page's element), so no
 * overflow or stacking context of the page can clip it.
 */
@Component({
  selector: 'sc-feedback-capture',
  standalone: true,
  host: { 'data-sc-capture-hide': '', 'aria-hidden': 'true' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (box(); as b) {
      <div class="flash" [class.dock]="b.dock" [style.top.px]="b.top" [style.left.px]="b.left" [style.width.px]="b.width" [style.height.px]="b.height"></div>
    }
  `,
  styles: [`
    :host { display: contents; }
    .flash {
      position: fixed;
      z-index: 1000;
      pointer-events: none;
      box-sizing: border-box;
      border: 2px solid var(--sc-accent-hot);
      border-radius: 6px;
      background: color-mix(in srgb, var(--sc-accent-hot) 14%, transparent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--sc-accent-hot) 30%, transparent);
      animation: flash-out 1.1s ease-out forwards;
    }
    /* The dock serves collaborators too: their colour, not the admin red. */
    .flash.dock {
      border-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 12%, transparent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--sc-accent) 28%, transparent);
    }
    @keyframes flash-out {
      0%, 55% { opacity: 1; }
      100% { opacity: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      .flash { animation: none; }
    }
  `],
})
export class FeedbackCaptureComponent {
  private readonly roles = inject(RoleService);
  private readonly spots = inject(FeedbackSpotService);
  private readonly peek = inject(FeedbackPeekService);
  private readonly area = inject(FeedbackAreaService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly box = signal<{ top: number; left: number; width: number; height: number; dock: boolean } | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** A capture just happened and its Alt is still down. */
  private altHeld = false;

  constructor() {
    effect((onCleanup) => {
      if ((!this.roles.isAdmin() && !this.spots.captureSink()) || typeof document === 'undefined') return;
      this.spots.captureActive.set(true);
      const onClick = (ev: MouseEvent) => this.onClick(ev);
      // The press would move focus or start a text selection on the way to the click.
      const onDown = (ev: MouseEvent) => {
        if (isCaptureClick(ev, this.targetOf(ev))) ev.preventDefault();
      };
      // On Windows the release of Alt can move the focus to the browser's menu button, away from
      // the bubble's text box. Only the release that ends a gesture is cancelled, no other Alt.
      const onKeyUp = (ev: KeyboardEvent) => {
        if (!this.altHeld) return;
        if (ev.key === 'Alt') ev.preventDefault();
        this.altHeld = ev.altKey;
      };
      const onBlur = () => (this.altHeld = false);
      document.addEventListener('click', onClick, true);
      document.addEventListener('mousedown', onDown, true);
      document.addEventListener('keyup', onKeyUp, true);
      window.addEventListener('blur', onBlur);
      const stopPeek = this.peek.listen();
      onCleanup(() => {
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('mousedown', onDown, true);
        document.removeEventListener('keyup', onKeyUp, true);
        window.removeEventListener('blur', onBlur);
        onBlur();
        stopPeek();
        this.spots.captureActive.set(false);
      });
    });
    // The flash must show over an element in full screen too (the gallery lightbox, #496).
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let unfollow: (() => void) | null = null;
    afterNextRender(() => (unfollow = followFullscreen(host)));
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.timer);
      unfollow?.();
    });
  }

  private targetOf(ev: Event): Element | null {
    return ev.target instanceof Element ? ev.target : null;
  }

  private onClick(ev: MouseEvent): void {
    const target = this.targetOf(ev);
    if (!target || !isCaptureClick(ev, target)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    this.altHeld = true;
    const el = meaningfulElement(target);
    const sink = this.spots.captureSink();
    if (sink) {
      sink(el, target);
      this.flash(el, true);
      return;
    }
    const spot = spotFor(this.spots.spots(), target);
    const line = captureLine(
      regionsFor(target, spot),
      inPage(target)
        ? { view: this.area.currentView(), path: typeof location === 'undefined' ? '' : location.pathname }
        : null,
      { role: roleOf(el), name: nameOf(el) },
      (key, params) => this.translate.instant(key, params),
    );
    this.spots.insert(line);
    this.flash(el, false);
  }

  private flash(el: Element, dock: boolean): void {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    this.box.set({ top: r.top - 2, left: r.left - 2, width: r.width + 4, height: r.height + 4, dock });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.box.set(null), CAPTURE_FLASH_MS);
  }
}
