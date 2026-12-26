import {
  ComponentRef,
  Directive,
  ElementRef,
  HostListener,
  Injectable,
  OnDestroy,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { ConnectedPosition, Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { ScTooltipComponent } from './sc-tooltip.component';

/**
 * The four tooltip categories (feedback #473, `.claude/deep-knowledge/design-system.md`
 * "Tooltips"):
 *  0. none    — the element's visible text already says it: no `[scTooltip]` at all.
 *  1. `label` — the tooltip IS the element's only name, or it explains a
 *               disabled state / spells out a truncated value. Short delay
 *               (500 ms) on hover — except on an action (a button or link
 *               whose tooltip only names it: a FAB, ✕, ★), which waits the
 *               long delay so it never pops up on the way to a click.
 *     `value` — like `label`, but always short: a button or link that is a data
 *               mark (a star on the map, a paint chip, a story bar), where the
 *               tooltip is what the reader is looking for.
 *  2. `info`  — long delay (1500 ms) on hover/keyboard focus: optional extra
 *               detail on an element that is already labelled (abbreviation,
 *               stat explanation, hint).
 *  3. `help`  — an explicit info / "?" icon: opens at once, but only on click
 *               (or Enter/Space), toggles, closes on a click beside it, Escape
 *               or Tab away; never on hover. (ui-defaults.md R1 opens its Help
 *               tier at 0 ms on hover; this project opens it on click only, #473.)
 * Without `scTooltipTier` the tier follows the host: a host whose tooltip is
 * its name (its `aria-label` says the same, or it shows no letter or digit —
 * ✕, ⋯, ★, an SVG) gets `label`, everything else `info`.
 */
export type ScTooltipTier = 'label' | 'value' | 'info' | 'help';

/** Info tier: the element is understandable without the tooltip
 *  (descriptions, hotkey hints, tips). ui-defaults.md R1. */
export const SC_TOOLTIP_INFO_DELAY = 1500;
/** Label tier off an action, and value tier: the tooltip explains a disabled
 *  state, shows a truncated value or names a data mark. ui-defaults.md R1. */
export const SC_TOOLTIP_LABEL_DELAY = 500;
/** Once a tooltip has closed, the next one (any instance) opens instantly if
 *  triggered within this window. Radix's `skipDelayDuration`. A short tooltip
 *  does not open the door for a button or link with the long delay. */
export const SC_TOOLTIP_SKIP_WINDOW = 300;
/** Grace period between "pointer/focus left" and actually closing — lets the
 *  pointer travel from the host onto the bubble (WCAG 2.2 SC 1.4.13,
 *  hoverable) without a flash-close. */
const SC_TOOLTIP_HOVER_GRACE = 150;
/** Touch: long-press duration that opens the tooltip instead of the tap. */
const SC_TOOLTIP_LONG_PRESS = 500;
/** Touch: pointer movement past this many px during the press cancels it —
 *  the user is scrolling/dragging, not asking for a tooltip. */
const SC_TOOLTIP_MOVE_TOLERANCE = 8;

/**
 * App-wide tooltip state: the skip-delay window is shared across every
 * tooltip, not per instance — moving the pointer from one icon straight to
 * the next must feel instant, matching Radix's `skipDelayDuration`. A root
 * service rather than a module variable, so each TestBed starts clean.
 */
@Injectable({ providedIn: 'root' })
export class ScTooltipState {
  lastCloseAt = 0;
  /** Hover delay of the tooltip that closed last (0 = help, opened by click). */
  lastCloseDelay = 0;
  /** Every live tooltip host, so a host can tell whether the pointer sits on
   *  a tooltip host nested inside it (a stat chip inside a slot card). */
  readonly hosts = new WeakMap<Element, ScTooltipDirective>();
}

/** Best-effort `:focus-visible` equivalent, tracked ourselves (rather than
 *  read via `Element.matches(':focus-visible')`) so the "keyboard focus opens
 *  instantly, mouse focus does not" behaviour is deterministic under test —
 *  the native pseudo-class's heuristics are keyed off trusted input events
 *  and are not reliably reproducible with synthetic ones. Same idea as the
 *  `focus-visible` polyfill: the last pointer/keyboard interaction decides. */
let lastInputWasKeyboard = false;
let modalityListenersInstalled = false;

function installModalityListeners(): void {
  if (modalityListenersInstalled || typeof document === 'undefined') return;
  modalityListenersInstalled = true;
  document.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key === 'Tab') lastInputWasKeyboard = true;
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    () => {
      lastInputWasKeyboard = false;
    },
    true,
  );
  document.addEventListener(
    'mousedown',
    () => {
      lastInputWasKeyboard = false;
    },
    true,
  );
}

/** Hosts whose click does something or leads somewhere. */
const ACTION_HOST = 'button, a[href], summary, [role="button"]';
/** Text a host shows as a word. A single letter (the β mark) or a count badge is a glyph. */
const WORD = /\p{L}{2}/u;
/** A host drawn as an info / question mark: there to explain, so it stays quick. */
const INFO_GLYPH = /^[iℹⓘ?!]\uFE0F?$/u;

const POSITIONS: ConnectedPosition[] = [
  // Above, centred (the default placement the contract asks for).
  { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom', offsetY: -8 },
  // Fallback: below.
  { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: 8 },
  // Fallback: left of the host.
  { originX: 'start', originY: 'center', overlayX: 'end', overlayY: 'center', offsetX: -8 },
  // Fallback: right of the host.
  { originX: 'end', originY: 'center', overlayX: 'start', overlayY: 'center', offsetX: 8 },
];

/** Over the host's bottom caption line: the bubble's bottom edge sits just below the host. */
const CAPTION_POSITION: ConnectedPosition = { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'bottom', offsetY: 10 };

/**
 * App-styled replacement for the native `title` attribute (ui-defaults.md
 * R0/R1): a CDK-overlay-portaled bubble (`sc-tooltip-bubble`), with
 * the two delay tiers plus the click-only info-icon tier ({@link ScTooltipTier}), WCAG 2.2 SC 1.4.13 hover/focus persistence, Escape
 * dismissal and a long-press affordance on touch.
 *
 * ```html
 * <button [scTooltip]="'codex.compare.pin' | translate" scTooltipTier="label" aria-label="...">★</button>
 * <button type="button" class="info-i" [scTooltip]="'codex.rank.rimNote' | translate" scTooltipTier="help"
 *         [attr.aria-label]="'common.infoAbout' | translate: { label: '…' }">i</button>
 * ```
 */
@Directive({
  selector: '[scTooltip]',
  standalone: true,
})
export class ScTooltipDirective implements OnDestroy {
  readonly scTooltip = input<string | null | undefined>(null);
  /** Category 1–3 (see {@link ScTooltipTier}); unset = decided from the host. */
  readonly scTooltipTier = input<ScTooltipTier | null | undefined>(undefined);
  readonly scTooltipDisabled = input(false);
  /**
   * Preferred side; the others stay as fallbacks. `below` for a host whose label sits right above it;
   * `caption` lays the bubble over the host's own bottom caption (a tile whose cut name it spells out),
   * so it covers neither the heading above nor the control below.
   */
  readonly scTooltipPlacement = input<'above' | 'below' | 'caption'>('above');

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly overlay = inject(Overlay);
  private readonly state = inject(ScTooltipState);

  private overlayRef: OverlayRef | null = null;

  private positions(): ConnectedPosition[] {
    const placement = this.scTooltipPlacement();
    if (placement === 'below') return [POSITIONS[1], POSITIONS[0], POSITIONS[2], POSITIONS[3]];
    if (placement === 'caption') return [CAPTION_POSITION, ...POSITIONS];
    return POSITIONS;
  }
  private bubble: ComponentRef<ScTooltipComponent> | null = null;

  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;

  private pointerDownAt: { x: number; y: number } | null = null;
  private isTouchOpen = false;
  private suppressNextClick = false;

  private hoveringHost = false;
  /** The pointer is over a nested tooltip host inside this one — the inner
   *  tooltip speaks, this one stays shut (one tooltip at a time, never a
   *  tooltip stacked over another). */
  private coveredByInner = false;
  private hoveringBubble = false;
  private focusedOpen = false;
  /** Opened by a click in `help` tier — stays until toggled, a click beside
   *  it, Escape or Tab away; hover and pointer-leave never close it. */
  private clickOpen = false;
  /** Attributes the help tier added to a host that is no native control,
   *  so they can be taken back when the tier changes. */
  private helpAttrs = false;
  private addedRole = false;
  private addedTabindex = false;

  private readonly uid = `sc-tooltip-${Math.random().toString(36).slice(2, 9)}`;

  constructor() {
    installModalityListeners();
    this.state.hosts.set(this.host.nativeElement, this);
    // A tooltip that is open while its text changes (★ pin → "pinned") says
    // the new text, instead of the one it opened with; an emptied text closes it.
    effect(() => {
      const text = this.scTooltip();
      untracked(() => {
        if (!this.bubble) return;
        if (text) this.bubble.setInput('text', text);
        else this.close();
      });
    });
    // Help tier: the host is a disclosure — it announces its state and is
    // reachable by keyboard even when it is a bare <span>.
    effect(() => {
      const click = this.scTooltipTier() === 'help';
      untracked(() => this.syncClickAttributes(click));
    });
  }

  /** The tier in effect: the explicit one, else the host decides (see {@link ScTooltipTier}). */
  tier(): ScTooltipTier {
    const explicit = this.scTooltipTier();
    if (explicit) return explicit;
    const el: HTMLElement = this.host.nativeElement;
    const text = (this.scTooltip() ?? '').trim();
    const ariaLabel = el.getAttribute('aria-label')?.trim();
    if (ariaLabel && ariaLabel === text) return 'label';
    return /[\p{L}\p{N}]/u.test(el.textContent ?? '') ? 'info' : 'label';
  }

  /** How long the pointer has to rest on the host before the tooltip opens. */
  private hoverDelay(): number {
    const tier = this.tier();
    if (tier === 'help') return 0;
    if (tier === 'info' || (tier === 'label' && this.namesAction())) return SC_TOOLTIP_INFO_DELAY;
    return SC_TOOLTIP_LABEL_DELAY;
  }

  /** The host is an action and the tooltip merely names it — as opposed to
   *  explaining why it is disabled or completing a cut-off text. */
  private namesAction(): boolean {
    const el: HTMLElement = this.host.nativeElement;
    if (!el.matches(ACTION_HOST)) return false;
    const shown = (el.textContent ?? '').trim();
    if (INFO_GLYPH.test(shown)) return false;
    if (el.getAttribute('aria-label')?.trim() === (this.scTooltip() ?? '').trim()) return true;
    if (el.matches(':disabled, [aria-disabled="true"]')) return false;
    return !WORD.test(shown);
  }

  private isHelpTier(): boolean {
    return this.scTooltipTier() === 'help';
  }

  private syncClickAttributes(click: boolean): void {
    const el: HTMLElement = this.host.nativeElement;
    if (click) {
      this.helpAttrs = true;
      el.setAttribute('aria-expanded', this.overlayRef ? 'true' : 'false');
      const native = el.matches('button, a[href], input, select, textarea, summary');
      if (!native && !el.hasAttribute('role')) {
        el.setAttribute('role', 'button');
        this.addedRole = true;
      }
      if (!native && !el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '0');
        this.addedTabindex = true;
      }
      return;
    }
    // Only undo what the help tier set: a host that is no help icon may own
    // its aria-expanded (a disclosure button with a label tooltip).
    if (!this.helpAttrs) return;
    this.helpAttrs = false;
    el.removeAttribute('aria-expanded');
    if (this.addedRole) el.removeAttribute('role');
    if (this.addedTabindex) el.removeAttribute('tabindex');
    this.addedRole = this.addedTabindex = false;
    if (this.clickOpen) this.close();
  }

  ngOnDestroy(): void {
    this.state.hosts.delete(this.host.nativeElement);
    this.clearAllTimers();
    this.disposeOverlay();
    if (this.isTouchOpen) document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
    if (this.clickOpen) document.removeEventListener('pointerdown', this.onDocumentPointerDownClick, true);
  }

  // Pointer, not mouse, events: a touch tap fires emulated mouseenter, which
  // would open the tooltip a moment after the tap — touch opens on long-press only.
  @HostListener('pointerenter', ['$event'])
  onPointerEnter(ev: PointerEvent): void {
    if (ev.pointerType === 'touch' || this.isHelpTier()) return;
    this.hoveringHost = true;
    this.cancelCloseTimer();
    if (!this.coveredByInner) this.scheduleOpen();
  }

  // pointerover bubbles and fires (before pointerenter) on every element the
  // pointer moves onto: it tells whether the pointer is on this host's own
  // area or on a nested tooltip host, whose tooltip then wins.
  @HostListener('pointerover', ['$event'])
  onPointerOver(ev: PointerEvent): void {
    if (ev.pointerType === 'touch' || this.isHelpTier()) return;
    const covered = this.innerHostAt(ev.target);
    if (covered === this.coveredByInner) return;
    this.coveredByInner = covered;
    if (covered) {
      this.cancelOpenTimer();
      if (!this.focusedOpen) this.close();
    } else if (this.hoveringHost) {
      this.scheduleOpen();
    }
  }

  /** Whether `target` lies inside a nested host whose tooltip would show. */
  private innerHostAt(target: EventTarget | null): boolean {
    const own: HTMLElement = this.host.nativeElement;
    let el = target instanceof Element ? target : null;
    while (el && el !== own) {
      if (this.state.hosts.get(el)?.canShow()) return true;
      el = el.parentElement;
    }
    return false;
  }

  /** Has something to say right now (text set, not disabled). */
  canShow(): boolean {
    // A help-tier icon inside a hover host does not silence the outer
    // tooltip on hover — it only speaks when clicked.
    return !!this.scTooltip() && !this.scTooltipDisabled() && !this.isHelpTier();
  }

  @HostListener('pointerleave', ['$event'])
  onPointerLeave(ev: PointerEvent): void {
    if (ev.pointerType === 'touch') return;
    this.hoveringHost = false;
    this.coveredByInner = false;
    this.cancelOpenTimer();
    this.scheduleCloseIfIdle();
  }

  // focusin/focusout, not focus/blur: they bubble, so a wrapper that carries
  // the tooltip of the control inside it (a disabled button's "why") opens on
  // keyboard focus of that control too. On a focusable host they fire the same.
  @HostListener('focusin')
  onFocus(): void {
    if (!lastInputWasKeyboard || this.isHelpTier()) return;
    this.focusedOpen = true;
    this.cancelCloseTimer();
    this.openNow();
  }

  @HostListener('focusout')
  onBlur(): void {
    // Help tier: Tab moving focus away closes it; a mouse click elsewhere is
    // handled by the document listener (focus may land on <body> first).
    if (this.isHelpTier()) {
      if (lastInputWasKeyboard && this.clickOpen) this.close();
      return;
    }
    this.focusedOpen = false;
    this.scheduleCloseIfIdle();
  }

  @HostListener('keydown', ['$event'])
  onKeydown(ev: KeyboardEvent): void {
    // Help tier on a host that is no native button: Enter/Space toggle it
    // (a <button> turns them into a click itself).
    if ((ev.key === 'Enter' || ev.key === ' ') && this.isHelpTier() && !this.isNativeButton(ev.target)) {
      ev.preventDefault();
      this.toggleClickOpen();
      return;
    }
    if (ev.key !== 'Escape' || !this.overlayRef) return;
    // Dismissible (WCAG 2.2 SC 1.4.13): closes the tooltip without moving
    // focus. Only swallowed from a parent (e.g. a dialog) while a tooltip
    // was actually open — otherwise Escape must reach the dialog untouched.
    ev.stopPropagation();
    this.close();
  }

  @HostListener('pointerdown', ['$event'])
  onPointerDown(ev: PointerEvent): void {
    // A long-press the browser took over (link menu, drag) never sent its click: a new press is a new tap.
    this.suppressNextClick = false;
    if (this.isHelpTier()) return;
    if (ev.pointerType !== 'touch') {
      // Pressed before the tooltip came: a button that opens something has
      // answered for itself, a late bubble would only cover what it opened.
      if (this.host.nativeElement.hasAttribute('aria-expanded')) this.cancelOpenTimer();
      return;
    }
    this.pointerDownAt = { x: ev.clientX, y: ev.clientY };
    this.clearLongPressTimer();
    this.longPressTimer = setTimeout(() => {
      this.isTouchOpen = true;
      this.suppressNextClick = true;
      this.openNow();
      document.addEventListener('pointerdown', this.onDocumentPointerDown, true);
    }, SC_TOOLTIP_LONG_PRESS);
  }

  @HostListener('pointermove', ['$event'])
  onPointerMove(ev: PointerEvent): void {
    if (ev.pointerType !== 'touch' || !this.pointerDownAt) return;
    const dx = Math.abs(ev.clientX - this.pointerDownAt.x);
    const dy = Math.abs(ev.clientY - this.pointerDownAt.y);
    if (dx > SC_TOOLTIP_MOVE_TOLERANCE || dy > SC_TOOLTIP_MOVE_TOLERANCE) this.clearLongPressTimer();
  }

  @HostListener('pointerup')
  onPointerUp(): void {
    this.clearLongPressTimer();
    this.pointerDownAt = null;
  }

  @HostListener('pointercancel')
  onPointerCancel(): void {
    this.clearLongPressTimer();
    this.pointerDownAt = null;
  }

  @HostListener('click', ['$event'])
  onClick(ev: MouseEvent): void {
    // Help tier: the click belongs to the tooltip alone — an info icon inside
    // a card link or a row button must not also navigate or toggle the row.
    if (this.isHelpTier()) {
      ev.preventDefault();
      ev.stopPropagation();
      this.toggleClickOpen();
      return;
    }
    // Touch: the long-press that opened the tooltip must not also fire the
    // host's own click action on release.
    if (!this.suppressNextClick) return;
    this.suppressNextClick = false;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }

  // -- open/close scheduling ------------------------------------------------

  private scheduleOpen(): void {
    if (this.scTooltipDisabled() || !this.scTooltip()) return;
    if (this.overlayRef) return;
    this.clearOpenTimer();
    const sinceClose = Date.now() - this.state.lastCloseAt;
    const delay = this.hoverDelay();
    const earned = this.state.lastCloseDelay >= delay || !this.host.nativeElement.matches(ACTION_HOST);
    const skip = earned && sinceClose >= 0 && sinceClose < SC_TOOLTIP_SKIP_WINDOW;
    if (skip) {
      this.openNow();
      return;
    }
    this.openTimer = setTimeout(() => this.openNow(), delay);
  }

  private scheduleCloseIfIdle(): void {
    this.clearCloseTimer();
    this.closeTimer = setTimeout(() => {
      if (!this.hoveringHost && !this.hoveringBubble && !this.focusedOpen && !this.clickOpen) this.close();
    }, SC_TOOLTIP_HOVER_GRACE);
  }

  private toggleClickOpen(): void {
    if (this.overlayRef) {
      this.close();
      return;
    }
    this.openNow();
    if (!this.overlayRef) return;
    this.clickOpen = true;
    this.host.nativeElement.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', this.onDocumentPointerDownClick, true);
  }

  private isNativeButton(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && target.matches('button, input[type="button"], input[type="submit"], summary');
  }

  /**
   * What the bubble is placed against. Normally the host; a host that draws
   * no box of its own (`display: contents` — a wrapper that only exists to
   * carry the tooltip of a disabled control without touching the layout)
   * measures 0×0 at the page origin, so the bubble anchors to its first
   * element child instead.
   */
  private anchorElement(): Element {
    const el: HTMLElement = this.host.nativeElement;
    const child = el.firstElementChild;
    if (child && el.getClientRects().length === 0) return child;
    return el;
  }

  private openNow(): void {
    this.clearOpenTimer();
    const text = this.scTooltip();
    if (!text || this.scTooltipDisabled()) return;
    if (this.overlayRef) return;

    const overlayRef = this.overlay.create({
      positionStrategy: this.overlay
        .position()
        .flexibleConnectedTo(this.anchorElement())
        .withPositions(this.positions())
        .withPush(true),
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
      panelClass: 'sc-tooltip-panel',
      // Never blocks pointer events on the page — only the bubble itself
      // (via its own CSS) is interactive, everything else stays click-through.
      disposeOnNavigation: true,
    });

    const componentRef = overlayRef.attach(new ComponentPortal(ScTooltipComponent));
    componentRef.setInput('text', text);
    componentRef.setInput('tooltipId', this.uid);

    overlayRef.overlayElement.addEventListener('mouseenter', this.onBubbleEnter);
    overlayRef.overlayElement.addEventListener('mouseleave', this.onBubbleLeave);
    // Dismissible from anywhere, not only while the host has focus: a tooltip
    // opened by hover must close on Escape too (bubble phase, so the host's own
    // listener runs first and keeps a parent dialog's Escape for itself).
    document.addEventListener('keydown', this.onDocumentKeydown);

    this.overlayRef = overlayRef;
    this.bubble = componentRef;
    this.applyDescribedBy(text);
  }

  private close(): void {
    if (!this.overlayRef) return;
    this.disposeOverlay();
    this.removeDescribedBy();
    this.state.lastCloseAt = Date.now();
    this.state.lastCloseDelay = this.hoverDelay();
    this.clearAllTimers();
    if (this.isTouchOpen) {
      this.isTouchOpen = false;
      document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
    }
    if (this.clickOpen) {
      this.clickOpen = false;
      document.removeEventListener('pointerdown', this.onDocumentPointerDownClick, true);
      if (this.isHelpTier()) this.host.nativeElement.setAttribute('aria-expanded', 'false');
    }
  }

  private disposeOverlay(): void {
    if (!this.overlayRef) return;
    // Its mouseleave listener goes with the pane: a pointer on it would count as hovering for good.
    this.hoveringBubble = false;
    // The CDK nulls the pane once the overlay is disposed from outside (a
    // route change tears the overlay container down before ngOnDestroy runs).
    const pane = this.overlayRef.overlayElement as HTMLElement | null;
    pane?.removeEventListener('mouseenter', this.onBubbleEnter);
    pane?.removeEventListener('mouseleave', this.onBubbleLeave);
    document.removeEventListener('keydown', this.onDocumentKeydown);
    this.overlayRef.dispose();
    this.overlayRef = null;
    this.bubble = null;
  }

  private readonly onDocumentKeydown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') this.close();
  };

  private readonly onBubbleEnter = (): void => {
    this.hoveringBubble = true;
    this.cancelCloseTimer();
  };

  private readonly onBubbleLeave = (): void => {
    this.hoveringBubble = false;
    this.scheduleCloseIfIdle();
  };

  /** Help tier: a pointerdown beside host and bubble closes it; one on the
   *  host is left to the click, which toggles. */
  private readonly onDocumentPointerDownClick = (ev: PointerEvent): void => {
    const target = ev.target instanceof Node ? ev.target : null;
    if (target && this.host.nativeElement.contains(target)) return;
    if (target && this.overlayRef?.overlayElement?.contains(target)) return;
    this.close();
  };

  /** Touch: any pointerdown elsewhere closes the open tooltip. */
  private readonly onDocumentPointerDown = (): void => {
    this.close();
  };

  // -- accessibility ---------------------------------------------------------

  private accessibleName(): string {
    const el = this.host.nativeElement;
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel?.trim()) return ariaLabel.trim();
    return el.textContent?.trim() ?? '';
  }

  /** Only set when the tooltip says something the accessible name doesn't
   *  already say — otherwise an icon button whose `aria-label` equals the
   *  tooltip text would have its name read twice. Pre-existing describedby
   *  ids are kept. */
  private applyDescribedBy(text: string): void {
    if (this.accessibleName() === text.trim()) return;
    const el = this.host.nativeElement;
    const existing = el.getAttribute('aria-describedby');
    const ids = existing ? existing.split(/\s+/).filter(Boolean) : [];
    if (!ids.includes(this.uid)) {
      ids.push(this.uid);
      el.setAttribute('aria-describedby', ids.join(' '));
    }
  }

  private removeDescribedBy(): void {
    const el = this.host.nativeElement;
    const existing = el.getAttribute('aria-describedby');
    if (!existing) return;
    const ids = existing.split(/\s+/).filter((id: string) => id && id !== this.uid);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  }

  // -- timers ----------------------------------------------------------------

  private clearOpenTimer(): void {
    if (this.openTimer === null) return;
    clearTimeout(this.openTimer);
    this.openTimer = null;
  }

  private cancelOpenTimer(): void {
    this.clearOpenTimer();
  }

  private clearCloseTimer(): void {
    if (this.closeTimer === null) return;
    clearTimeout(this.closeTimer);
    this.closeTimer = null;
  }

  private cancelCloseTimer(): void {
    this.clearCloseTimer();
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer === null) return;
    clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }

  private clearAllTimers(): void {
    this.clearOpenTimer();
    this.clearCloseTimer();
    this.clearLongPressTimer();
  }
}
