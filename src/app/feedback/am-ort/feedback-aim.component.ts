import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { FeedbackSpotService } from '../feedback-spot.service';
import { captureLine, meaningfulElement, nameOf, regionsFor, roleOf, spotFor } from '../feedback-capture.util';
import { FeedbackDockService } from './feedback-dock.service';
import { DOCK_UI, rectOf } from './pin-placement';
import type { FeedbackRect } from '../feedback-context';
import type { FeedbackSpot } from '../feedback-spot.service';

/**
 * „Loadout › Waffen › Button „S4““ — the pin label of a picked element, the
 * same naming the Ctrl+Alt+click capture writes. `el` is the meaningful element.
 */
export function pinLabel(el: Element, spots: readonly FeedbackSpot[], t: (key: string, params?: Record<string, string>) => string): string {
  const spot = spotFor(spots, el);
  return captureLine(regionsFor(el, spot), null, { role: roleOf(el), name: nameOf(el) }, t);
}

/** The element under a point, looking through the aim overlay and the feedback UI itself. */
export function elementUnder(doc: Document, x: number, y: number, overlay: Element | null): Element | null {
  const stack = typeof doc.elementsFromPoint === 'function' ? doc.elementsFromPoint(x, y) : [];
  for (const el of stack) {
    if (overlay && (el === overlay || overlay.contains(el))) continue;
    if (el.closest(DOCK_UI)) continue;
    if (el === doc.documentElement || el === doc.body) return null;
    return el;
  }
  return null;
}

/**
 * Crosshair mode (A1): the dock's crosshair button beside „Melden“ (which opens
 * the text box for the whole page straight away, #463).
 *
 * A full-screen transparent layer catches the next click, so nothing on the page
 * reacts to it (no link follows, no button fires); the element under the
 * pointer is read through the layer with `elementsFromPoint`. The dock stays
 * above the layer, so pressing the crosshair again or Esc cancels. Keyboard and
 * touch: the hint bar offers „Ganze Seite“, which pins the topic to the page
 * itself.
 */
@Component({
  selector: 'sc-feedback-aim',
  standalone: true,
  imports: [TranslatePipe, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (active()) {
      <!-- Pointer-only by design: the keyboard path is the hint bar's „Ganze Seite“ and Esc. -->
      <div #layer class="layer" aria-hidden="true" (pointermove)="onMove($event)" (click)="onPick($event)"></div>
      @if (box(); as b) {
        <div class="hl" aria-hidden="true"
             [style.left.px]="b.x - 3" [style.top.px]="b.y - 3" [style.width.px]="b.w + 6" [style.height.px]="b.h + 6"></div>
      }
      <div class="hint" role="status">
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle class="dot" cx="12" cy="12" r="1.25"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5"/></svg>
        <span class="txt">{{ 'feedbackDock.aim.hint' | translate }}</span>
        <kbd>Esc</kbd>
        <button type="button" scAction tier="secondary" (click)="pickPage()">{{ 'feedbackDock.aim.wholePage' | translate }}</button>
        <button type="button" scAction tier="secondary" (click)="dock.cancelAim()">{{ 'feedbackDock.aim.cancel' | translate }}</button>
      </div>
    }
  `,
  styles: [`
    .layer { position: fixed; inset: 0; z-index: 1370; cursor: crosshair; background: transparent; touch-action: manipulation; }
    .hl { position: fixed; z-index: 1371; pointer-events: none; border: 2px solid var(--sc-accent); border-radius: 4px;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--sc-accent) 20%, transparent); transition: all 80ms ease-out; }
    /* ds-new: hint bar of the crosshair mode — floating top strip, StarUI candidate "mode hint bar". */
    .hint { position: fixed; z-index: 1372; top: calc(var(--sc-chrome-top, 24px) + 8px); left: var(--sc-mid, 50%); transform: translateX(-50%);
      display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 16px); box-sizing: border-box;
      padding: 6px 6px 6px 16px; border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); border-radius: 999px;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1)); box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-glow);
      font-size: max(0.84rem, var(--sc-fs-floor)); color: var(--sc-fg-0); }
    .ico { flex: none; width: 18px; height: 18px; fill: none; stroke: var(--sc-accent); stroke-width: 1.8; stroke-linecap: round; }
    .ico .dot { fill: var(--sc-accent); stroke: none; }
    .txt { min-width: 0; }
    kbd { padding: 1px 6px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-0);
      font: 600 max(0.74rem, var(--sc-fs-floor)) / 1.4 var(--sc-font-body); color: var(--sc-fg-1); }
    @media (max-width: 720px) {
      .hint { flex-wrap: wrap; justify-content: center; border-radius: 8px; padding: 8px 12px; width: calc(100vw - 16px); }
      kbd { display: none; }
    }
    @media (prefers-reduced-motion: reduce) { .hl { transition: none; } }
  `],
})
export class FeedbackAimComponent {
  readonly dock = inject(FeedbackDockService);
  private readonly spots = inject(FeedbackSpotService);
  private readonly translate = inject(TranslateService);
  private readonly layer = viewChild<ElementRef<HTMLElement>>('layer');

  readonly active = computed(() => this.dock.mode() === 'aiming');
  readonly box = signal<FeedbackRect | null>(null);

  constructor() {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.active()) {
        e.preventDefault();
        e.stopPropagation();
        this.dock.cancelAim();
      }
    };
    document.addEventListener('keydown', onKey, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('keydown', onKey, true));
    effect(() => {
      if (!this.active()) this.box.set(null);
    });
  }

  private target(e: MouseEvent): Element | null {
    const raw = elementUnder(document, e.clientX, e.clientY, this.layer()?.nativeElement ?? null);
    return raw ? meaningfulElement(raw) : null;
  }

  onMove(e: PointerEvent): void {
    const el = this.target(e);
    this.box.set(el ? rectOf(el) : null);
  }

  onPick(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const el = this.target(e);
    if (!el) return;
    void this.dock.pick(el, this.labelFor(el), 'aim');
  }

  /** Keyboard / touch path: the topic hangs on the page as a whole, its bubble rises out of the dock like „Melden“. */
  pickPage(): void {
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    void this.dock.pick(main, this.translate.instant('feedbackDock.bubble.wholePage'), 'page', document.querySelector('sc-feedback-dock .report'));
  }

  private labelFor(el: Element): string {
    return pinLabel(el, this.spots.spots(), (key, params) => this.translate.instant(key, params) as string);
  }
}
