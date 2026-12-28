import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  NgZone,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { PHONE_QUERY } from '../../core/viewport-mode';
import { FeedbackComposerComponent, ComposerPayload } from '../../admin/feedback/feedback-composer.component';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScDialogDirective } from '../../shared/dialog/sc-dialog.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { FeedbackAreaService } from '../feedback-area.service';
import { captureFeedbackContext } from '../feedback-context';
import { UserFeedbackService } from '../user-feedback.service';
import { feedbackErrorKey } from './dock-errors';
import { pastesImage } from './clipboard-offer';
import { FeedbackDockService, OpenBubble } from './feedback-dock.service';
import { isFeedbackPress } from '../../core/feedback-press.util';
import { isPlainLeftClick } from '../../core/modified-click.util';
import { holdTextFocus } from './text-focus-hold';
import { splitSpotPath } from './spot-path';
import { BubblePlacement, DOCK_UI, dockBubbleX, naturalHeight, placeBubble, rectOf } from './pin-placement';

/** Space between the dock's top edge and a bubble standing on it (the tail's 7px fit in). */
const DOCK_GAP = 14;

/** Where a docked bubble stands: its left edge, tail x, distance from the viewport bottom, height cap. */
interface DockedPlacement {
  left: number;
  tailX: number;
  bottom: number;
  maxHeight: number;
}

/** Overlays that belong to the bubble's own work (confirm dialog, lightbox, annotate, tooltips). */
const OWN_OVERLAYS = `${DOCK_UI}, .cdk-overlay-container, .sc-dialog, sc-confirm-dialog, sc-tooltip`;

/**
 * Does a press beside the open bubble close it? Only a plain left press (#479): a
 * Ctrl+Alt+click is the capture gesture, whose click then RE-AIMS this bubble — closing
 * it first dropped the unsent text and the new bubble started empty. A middle press or
 * Ctrl/⌘+click on a link opens a tab, a right press a context menu: neither leaves the bubble.
 */
export function closesBubble(e: MouseEvent): boolean {
  return isPlainLeftClick(e) && !isFeedbackPress(e);
}

/**
 * The bubble at the spot (A1–A3, A5, A7, A11): a new topic. A filed
 * topic opens as a card in the panel instead (`sc-topic-card`).
 *
 * Desktop: anchored at the element, below it or flipped above, clamped into the
 * viewport with its height capped, so it is never clipped (pin-placement.ts);
 * an element that fills the view gets the bubble laid over its top edge. Above
 * the dock's top edge only, so the dock never covers it. A topic about the page
 * as a whole („Melden“, „Ganze Seite“) is `docked`: the bubble stands on the
 * dock and grows upward out of the report button (#463).
 * Phone: a bottom sheet. It is non-modal: a click beside it closes it, and
 * unsent text comes back through the undo toast (#480) — nothing typed is lost
 * for good, so the "input dialogs never close on a click beside them" rule's
 * reason does not apply. Re-aiming or another page carries the text along.
 * There are no drafts to see: no draft pin, no draft list, no draft label.
 */
@Component({
  selector: 'sc-feedback-bubble',
  standalone: true,
  imports: [
    TranslatePipe,
    FeedbackComposerComponent,
    ScActionDirective,
    ScDialogDirective,
    ScTooltipDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bubble(); as b) {
      @if (phone()) { <div class="scrim" animate.enter="fade-in" animate.leave="fade-out" aria-hidden="true"></div> }
      <section #box class="bub" animate.enter="bub-in" animate.leave="bub-out" [class.sheet]="phone()"
               [class.docked]="docked()" [class.above]="!docked() && place()?.side === 'above'"
               [class.over]="!docked() && place()?.side === 'over'" [class.unplaced]="!phone() && !docked() && !place()"
               role="dialog" aria-modal="false" [attr.aria-label]="'feedbackDock.bubble.new' | translate"
               scDialog [scDialogModal]="false" (scDialogEscape)="dock.collapse()" (paste)="onPaste($event)"
               [style.top.px]="phone() || docked() ? null : place()?.top"
               [style.left.px]="phone() ? null : docked() ? dockPlace()?.left : place()?.left"
               [style.bottom.px]="docked() ? dockPlace()?.bottom : null"
               [style.max-height.px]="phone() ? null : docked() ? dockPlace()?.maxHeight : place()?.maxHeight"
               [style.--tail-x]="((docked() ? dockPlace()?.tailX : place()?.tailX) ?? 40) + 'px'">
        @if (phone()) { <span class="grab" aria-hidden="true"></span> }
        <header class="bh">
          <span class="bt">{{ 'feedbackDock.bubble.new' | translate }}</span>
          <button type="button" scAction tier="tertiary" (click)="dock.collapse()"
                  [attr.aria-label]="'feedbackDock.bubble.close' | translate"
                  [scTooltip]="'feedbackDock.bubble.close' | translate">
            <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </header>

        <!-- A2/A3: the shared composer — text, limit, dictation, several images, paste, drop,
             admins also files; the page screenshot is seeded as its first attachment and removable there.
             Its text is kept quietly on the account (#480: no draft label here). -->
        <sc-feedback-composer
          [draftScope]="b.scope"
          [draftState]="false"
          [frameless]="true"
          [compact]="true"
          [allowFiles]="roles.isAdmin()"
          [complexToggle]="roles.isAdmin()"
          [focusOnOpen]="true"
          [busy]="dock.capturing()"
          placeholder="feedbackDock.bubble.placeholder"
          sendLabel="feedbackDock.bubble.send"
          [onSubmit]="submitText" />
        @if (dock.clipboardOffer(); as offer) {
          @if (offer.scope === b.scope) {
            <!-- #531: the clipboard already holds an image — offered instead of the automatic page screenshot. -->
            <div class="clip" role="group" [attr.aria-label]="'feedbackDock.clipboard.question' | translate">
              <img class="clip-thumb" [src]="offer.url" alt="" />
              <span class="clip-q" role="status">{{ 'feedbackDock.clipboard.question' | translate }}</span>
              <button type="button" scAction tier="secondary" (click)="dock.acceptClipboardOffer()">
                {{ 'feedbackDock.clipboard.add' | translate }}
              </button>
              <button type="button" scAction tier="tertiary" (click)="dock.dismissClipboardOffer()"
                      [attr.aria-label]="'feedbackDock.clipboard.dismiss' | translate"
                      [scTooltip]="'feedbackDock.clipboard.dismiss' | translate">
                <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
              </button>
            </div>
          }
        }
        @if (dock.capturing()) {
          <p class="note" role="status">{{ 'feedbackDock.aim.capturing' | translate }}</p>
        } @else if (dock.captureError(); as errKey) {
          <!-- #488: a failed page image says so; the composer's camera tile can still take one. -->
          <p class="note" role="status">{{ 'feedbackDock.aim.captureFailed' | translate }} {{ errKey | translate }}</p>
        }
        <!-- A5: collapsed context line, expandable. #530: one line, only where it is; when the room runs
             out the first segment and the element stay and the middle collapses to "…". The full sentence
             (what goes along) stays for screen readers, the full path in the tooltip and the list below. -->
        @let spotLabel = b.spot?.label || ('feedbackDock.bubble.wholePage' | translate);
        @let path = spotPath();
        <button type="button" class="ctx" [attr.aria-expanded]="ctxOpen()" (click)="ctxOpen.set(!ctxOpen())"
                [scTooltip]="spotLabel" scTooltipTier="label">
          <span class="sc-sr-only">{{ 'feedbackDock.bubble.context' | translate: { spot: spotLabel } }}</span>
          <span class="path" aria-hidden="true">
            <span class="seg head">{{ path.head || spotLabel }}</span>
            @if (path.middle) {
              <span class="sep">›</span><span class="seg mid">{{ path.middle }}</span>
            }
            @if (path.tail) {
              <span class="sep">›</span><span class="seg tail">{{ path.tail }}</span>
            }
          </span>
          <span class="chev" [class.open]="ctxOpen()" aria-hidden="true">▸</span>
        </button>
        @if (ctxOpen()) {
          <dl class="ctx-list">
            <dt>{{ 'feedbackDock.ctx.page' | translate }}</dt><dd>{{ context().route }}</dd>
            @if (context().view) { <dt>{{ 'feedbackDock.ctx.view' | translate }}</dt><dd>{{ context().view }}</dd> }
            <dt>{{ 'feedbackDock.ctx.device' | translate }}</dt>
            <dd>{{ context().device.browser }} · {{ context().device.viewport.w }}×{{ context().device.viewport.h }}
              · {{ (context().device.isPhone ? 'feedbackDock.ctx.phone' : 'feedbackDock.ctx.desktop') | translate }}</dd>
            <dt>{{ 'feedbackDock.ctx.version' | translate }}</dt><dd>{{ context().appVersion }}</dd>
            <dt>{{ 'feedbackDock.ctx.spot' | translate }}</dt><dd>{{ b.spot?.label || ('feedbackDock.bubble.wholePage' | translate) }}</dd>
          </dl>
        }
        @if (feedback.error(); as err) {
          <p class="err" role="alert">{{ errorKey(err) | translate }}</p>
        }
      </section>
    }
  `,
  styles: [`
    .scrim { position: fixed; inset: 0; z-index: 1401; background: rgba(3, 10, 16, 0.55); }
    /* ds-new: speech bubble anchored at a spot (tail toward the anchor), StarUI candidate "spot bubble". */
    .bub { position: fixed; z-index: 1390; width: 392px; max-width: calc(100vw - 16px); box-sizing: border-box;
      display: flex; flex-direction: column; gap: 12px; padding: 12px; overflow: auto;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); border-radius: 8px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-glow); font-size: max(0.86rem, var(--sc-fs-floor)); line-height: 1.4; }
    /* Pops out of its anchor: grows from the tail's side (below the element, or above it when flipped). */
    .bub { transform-origin: var(--tail-x, 40px) 0; }
    .bub.above { transform-origin: var(--tail-x, 40px) 100%; }
    .bub-in { animation: bub-in 240ms cubic-bezier(0.22, 1, 0.36, 1); }
    .bub-out { animation: bub-out 140ms ease-in forwards; pointer-events: none; }
    .bub.sheet.bub-in { animation-name: sheet-up; animation-duration: 300ms; }
    .bub.sheet.bub-out { animation-name: sheet-down; animation-duration: 200ms; }
    .fade-in { animation: fade 200ms ease; }
    .fade-out { animation: fade 160ms ease reverse forwards; }
    @keyframes bub-in { from { opacity: 0; transform: translateY(var(--bub-dy, -6px)) scale(0.94); } }
    @keyframes bub-out { to { opacity: 0; transform: scale(0.96); } }
    @keyframes sheet-up { from { transform: translateY(100%); } }
    @keyframes sheet-down { to { transform: translateY(100%); } }
    @keyframes fade { from { opacity: 0; } }
    .bub.above { --bub-dy: 6px; }
    .bub:not(.sheet)::before { content: ''; position: absolute; top: -7px; left: calc(var(--tail-x, 40px) - 6px); width: 12px; height: 12px;
      background: var(--sc-bg-2); border-left: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border));
      border-top: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); transform: rotate(45deg); }
    .bub.above:not(.sheet)::before { top: auto; bottom: -7px; transform: rotate(225deg); background: var(--sc-bg-1); }
    /* Unplaced for one frame: invisible but focusable — a visibility:hidden field ignores focus(),
       which left the text box without the caret until the page screenshot arrived (#490). */
    .bub.unplaced { opacity: 0; pointer-events: none; }
    /* The anchor fills the view: the bubble lies over its top edge, no tail to point with. */
    .bub.over { transform-origin: var(--tail-x, 40px) 0; }
    .bub.over:not(.sheet)::before { display: none; }
    /* #463: „Melden“ — standing on the dock, growing upward out of the report button; never over the dock.
       The calc lines are the first frame's fallback until the dock is measured. */
    .bub.docked { top: auto; right: var(--sc-fab-inset); bottom: calc(var(--sc-fab-inset) + var(--sc-fab-size) + 14px);
      max-height: calc(100vh - var(--sc-fab-inset) - var(--sc-fab-size) - 14px - var(--sc-chrome-top, 24px));
      max-height: calc(100dvh - var(--sc-fab-inset) - var(--sc-fab-size) - 14px - var(--sc-chrome-top, 24px));
      transform-origin: var(--tail-x, 40px) calc(100% + 14px); }
    .bub.docked:not(.sheet)::before { top: auto; bottom: -7px; transform: rotate(225deg); background: var(--sc-bg-1); }
    .bub.docked.bub-in { animation: dock-in 280ms cubic-bezier(0.22, 1, 0.36, 1); }
    @keyframes dock-in { from { opacity: 0; transform: translateY(10px) scale(0.2); } 40% { opacity: 1; } }
    .bub:focus-visible { outline: none; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-focus-ring); }
    .bh { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .bt { display: inline-flex; align-items: center; gap: 8px; min-width: 0; font-family: var(--sc-font-display);
      font-size: max(0.82rem, var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; font-weight: 600; color: var(--sc-fg-0); }
    .ctx { display: flex; justify-content: space-between; align-items: center; gap: 8px; width: 100%; padding: 6px 8px;
      border: 1px dashed var(--sc-border); border-radius: 4px; background: transparent; font: inherit;
      font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); text-align: left; cursor: pointer; }
    /* #530: never wraps. The middle gives way first (down to its "…"), then head and element share the
       cut with the head giving more, so both "where" and "which" stay readable. */
    .path { display: flex; align-items: baseline; gap: 4px; min-width: 0; flex: 1 1 auto; white-space: nowrap; overflow: hidden; }
    .seg { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .head { flex: 0 3 auto; }
    .mid { flex: 0 100000 auto; min-width: 1.2em; }
    .tail { flex: 0 1 auto; }
    .sep { flex: none; }
    .chev { flex: none; }
    .ctx:hover { border-color: var(--sc-accent); color: var(--sc-fg-1); }
    .ctx:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .chev { transition: transform 120ms ease-out; }
    .chev.open { transform: rotate(90deg); }
    .ctx-list { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: max(0.78rem, var(--sc-fs-floor)); }
    .ctx-list dt { color: var(--sc-fg-2); }
    .ctx-list dd { margin: 0; min-width: 0; overflow-wrap: anywhere; color: var(--sc-fg-1); }
    /* ds-ok: #531 inline question about the clipboard image (thumbnail, text, add / dismiss), local to this bubble. */
    .clip { display: flex; align-items: center; gap: 8px; padding: 8px; border: 1px solid var(--sc-border);
      border-radius: 4px; background: var(--sc-bg-1); }
    .clip-thumb { flex: none; width: 48px; height: 48px; object-fit: cover; border-radius: 2px; border: 1px solid var(--sc-border); }
    .clip-q { flex: 1 1 auto; min-width: 0; font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-1); }
    .note { margin: 0; font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .err { margin: 0; color: var(--sc-danger); font-size: max(0.8rem, var(--sc-fs-floor)); }
    /* A11: phones get a bottom sheet over a scrim, height in dvh so the URL bar never cuts it. */
    .bub.sheet { z-index: 1402; left: 0; right: 0; bottom: 0; top: auto; width: 100%; max-width: none; border-radius: 8px 8px 0 0;
      border-width: 1px 0 0; padding: 8px 16px calc(16px + env(safe-area-inset-bottom, 0px));
      max-height: 85vh; max-height: 85dvh; box-shadow: 0 -18px 40px rgba(0, 0, 0, 0.5); }
    .grab { align-self: center; width: 40px; height: 4px; border-radius: 999px; background: var(--sc-bg-3); }
    @media (prefers-reduced-motion: reduce) { .chev { transition: none; } .bub-in, .bub-out, .bub.docked.bub-in, .fade-in, .fade-out { animation: none; } }
  `],
})
export class FeedbackBubbleComponent {
  readonly dock = inject(FeedbackDockService);
  readonly feedback = inject(UserFeedbackService);
  readonly roles = inject(RoleService);
  private readonly areas = inject(FeedbackAreaService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly injector = inject(Injector);
  private releaseFocus: (() => void) | null = null;

  readonly bubble = this.dock.bubble;
  readonly ctxOpen = signal(false);
  readonly place = signal<BubblePlacement | null>(null);
  readonly dockPlace = signal<DockedPlacement | null>(null);
  readonly phone = signal(typeof matchMedia === 'function' ? matchMedia(PHONE_QUERY).matches : false);
  private readonly tick = signal(0);

  /** A topic about the whole page stands on the dock (desktop; phones keep the bottom sheet). */
  readonly docked = computed(() => !!this.bubble()?.docked && !this.phone());
  /** A5: what goes with the topic, read live so the expanded list is honest. */
  /** #530: the spot label split for the one-line context (first › … › element). */
  readonly spotPath = computed(() => splitSpotPath(this.bubble()?.spot?.label ?? ''));
  readonly context = computed(() => {
    this.tick();
    const b = this.bubble();
    return captureFeedbackContext(b?.route ?? '/', { view: this.areas.currentView(), spot: b?.spot ?? null });
  });

  readonly submitText = async (payload: ComposerPayload): Promise<boolean> => {
    const b = this.bubble();
    return b ? this.dock.submit(b, payload) : false;
  };

  /** #531: the person pasted an image themselves (the composer attaches it): the question is answered. */
  onPaste(e: ClipboardEvent): void {
    if (pastesImage(e)) this.dock.clipboardPasted();
  }

  constructor() {
    const mq = typeof matchMedia === 'function' ? matchMedia(PHONE_QUERY) : null;
    const onMq = () => this.phone.set(!!mq?.matches);
    mq?.addEventListener('change', onMq);

    // Only an open bubble follows the page. Outside the zone: a scroll listener in the zone ran a
    // whole-app change detection on every scroll event, bubble or not (Verse hub scroll jank).
    const reflow = () => {
      if (this.bubble()) this.tick.update((n) => n + 1);
    };
    inject(NgZone).runOutsideAngular(() => {
      window.addEventListener('resize', reflow, { passive: true });
      window.addEventListener('scroll', reflow, { capture: true, passive: true });
    });

    // A click beside the bubble closes it (unsent text → undo toast, #480). Pointerdown,
    // so the click that follows still reaches what was clicked. Not the capture gesture
    // (Ctrl+Alt+click, #479): its click re-aims this bubble, text and all (dock.pick).
    const onDown = (e: PointerEvent) => {
      if (!this.bubble()) return;
      const target = e.target as Element | null;
      if (!target || this.host.nativeElement.contains(target) || target.closest(OWN_OVERLAYS)) return;
      if (closesBubble(e)) this.dock.collapse();
    };
    document.addEventListener('pointerdown', onDown, true);

    // Every pick puts the caret in the text box (#487): a re-aim keeps the composer mounted, and a picked
    // link can take focus back after the Ctrl+Alt+click — the hold brings it home for a moment.
    effect(() => {
      if (!this.dock.focusTick()) return;
      untracked(() => afterNextRender(() => {
        this.releaseFocus?.();
        const box = this.box()?.nativeElement;
        this.releaseFocus = box ? holdTextFocus(box) : null;
      }, { injector: this.injector }));
    });

    // The content grows after the first placement (the seeded page screenshot decodes, an image
    // joins, the context list opens) without a change detection run or a resize: re-place on every
    // size change of the bubble's parts, so the cap follows the content instead of scrolling (#466).
    // Each part is observed once (observing it again would report again and loop through the tick).
    const grow = typeof ResizeObserver === 'function' ? new ResizeObserver(reflow) : null;
    const watched = new Set<Element>();

    inject(DestroyRef).onDestroy(() => {
      grow?.disconnect();
      mq?.removeEventListener('change', onMq);
      window.removeEventListener('resize', reflow);
      window.removeEventListener('scroll', reflow, true);
      document.removeEventListener('pointerdown', onDown, true);
      this.releaseFocus?.();
    });

    // A new bubble never borrows the last one's place for its first frame.
    effect(() => {
      this.bubble();
      untracked(() => {
        this.place.set(null);
        this.dockPlace.set(null);
      });
    });

    afterRenderEffect(() => {
      this.tick();
      const b = this.bubble();
      const el = this.box()?.nativeElement;
      if (!b || !el || this.phone()) {
        grow?.disconnect();
        watched.clear();
        return;
      }
      for (const part of Array.from(el.children)) {
        if (watched.has(part)) continue;
        watched.add(part);
        grow?.observe(part);
      }
      if (this.docked()) this.dockPlace.set(this.measureDocked(b, el));
      else this.place.set(this.measure(b, el));
    });
  }

  /** The dock's top edge: bubbles stay above it, the dock is never covered. */
  private dockTop(): number {
    const bar = document.querySelector('sc-feedback-dock .bar');
    const top = bar ? bar.getBoundingClientRect().top : window.innerHeight;
    return top > 0 ? Math.min(top, window.innerHeight) : window.innerHeight;
  }

  private measure(b: OpenBubble, el: HTMLElement): BubblePlacement {
    const vp = { w: window.innerWidth, h: this.dockTop() };
    const anchor = b.anchor && b.anchor.isConnected
      ? rectOf(b.anchor)
      : { x: vp.w / 2 - 1, y: 72, w: 2, h: 2 };
    return placeBubble(anchor, { w: el.offsetWidth, h: naturalHeight(el) }, vp);
  }

  private measureDocked(b: OpenBubble, el: HTMLElement): DockedPlacement | null {
    const btn = b.anchor?.isConnected && b.anchor.closest('sc-feedback-dock')
      ? b.anchor
      : document.querySelector('sc-feedback-dock .report');
    if (!btn) return null;
    const vpH = window.innerHeight;
    const bottom = Math.round(vpH - this.dockTop() + DOCK_GAP);
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sc-chrome-top')) || 24;
    return { ...dockBubbleX(rectOf(btn), el.offsetWidth, window.innerWidth), bottom, maxHeight: Math.max(160, vpH - bottom - top) };
  }

  readonly errorKey = feedbackErrorKey;
}
