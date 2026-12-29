import { Injectable, signal } from '@angular/core';
import { FEEDBACK_TOOL_UI, isFeedbackUi } from '../../core/feedback-press.util';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT', 'META']);

/** Live regions keep announcing (toasts, status) even while a modal is open. */
const LIVE_SELECTOR = '[aria-live], [role="status"], [role="alert"], [role="log"]';

function isLiveRegion(el: Element): boolean {
  if (el.hasAttribute('aria-live')) return true;
  const role = el.getAttribute('role');
  return role === 'status' || role === 'alert' || role === 'log';
}

/**
 * Makes everything outside the topmost open modal dialog `inert` (no focus, no
 * pointer, hidden from assistive tech) — the shell, its floating buttons and
 * the feedback launchers included. `[scDialog]` registers a modal on open and
 * unregisters it on destroy, so a route change that tears the dialog down
 * restores the page too.
 *
 * Instead of marking fixed regions, the service walks from the dialog up to
 * `<body>` and marks every sibling off that path. That works the same for a
 * dialog inside the shell and for one in a CDK overlay container, and it never
 * marks an ancestor of the dialog (which would make the dialog itself inert).
 * With nested modals only the topmost one is live: the stack is recomputed on
 * every change. Elements that were already `inert` are left as they were, and
 * elements added later (select lists, tooltips) are not touched.
 *
 * The feedback tool stays live (admin feedback #496): the dock with its bubble,
 * the old admin panel and the capture flash (`FEEDBACK_TOOL_UI`) are skipped like
 * a live region, so an admin or collaborator can Ctrl+Alt+click into a lightbox or a
 * popup and write about it. It renders above every popup layer anyway. Only a
 * modal the feedback tool opened itself (a confirm from a topic card: focus was in
 * the feedback UI when it opened) leaves the tool inert too.
 */
@Injectable({ providedIn: 'root' })
export class ModalInertService {
  private readonly stack: HTMLElement[] = [];
  /** Modals opened from within the feedback tool: under them the tool goes inert like the page. */
  private readonly fromFeedback = new WeakSet<HTMLElement>();
  private marked: Element[] = [];
  private readonly openCountState = signal(0);
  /** Number of open modal dialogs as a signal: a consumer that paused work under a modal resumes when it reads 0. */
  readonly openCount = this.openCountState.asReadonly();

  /** `opener`: what had focus when the modal opened (decides whether the feedback tool stays live). */
  register(host: HTMLElement, opener: Element | null = null): void {
    if (this.stack.includes(host)) return;
    if (isFeedbackUi(opener)) this.fromFeedback.add(host);
    this.stack.push(host);
    this.openCountState.set(this.stack.length);
    this.apply();
  }

  unregister(host: HTMLElement): void {
    const at = this.stack.indexOf(host);
    if (at < 0) return;
    this.stack.splice(at, 1);
    this.openCountState.set(this.stack.length);
    this.apply();
  }

  /** Number of open modal dialogs (for tests). */
  get depth(): number {
    return this.stack.length;
  }

  private apply(): void {
    for (const el of this.marked) el.removeAttribute('inert');
    this.marked = [];
    // Drop hosts that left the DOM without a destroy hook.
    const top = [...this.stack].reverse().find((h) => h.isConnected);
    if (!top) return;
    const spare = this.fromFeedback.has(top) ? null : FEEDBACK_TOOL_UI;
    let node: HTMLElement = top;
    // Up to <body>, not past it: <head> is no content and stays untouched.
    while (node.parentElement && node !== node.ownerDocument.body) {
      const parent: HTMLElement = node.parentElement;
      for (const sib of Array.from(parent.children)) {
        if (sib === node || sib.classList.contains('cdk-focus-trap-anchor')) continue;
        this.markOutside(sib, spare);
      }
      node = parent;
    }
  }

  /**
   * Marks one element outside the dialog inert — unless it is, or holds, a live
   * region (or the feedback tool, `spare`): an inert ancestor would silence a toast
   * or status line nested in it, so such an element is not marked itself, only its
   * children (recursively).
   */
  private markOutside(el: Element, spare: string | null): void {
    if (SKIP_TAGS.has(el.tagName) || isLiveRegion(el) || el.hasAttribute('inert')) return;
    if (spare && el.matches(spare)) return;
    if (el.querySelector(spare ? `${LIVE_SELECTOR}, ${spare}` : LIVE_SELECTOR)) {
      for (const child of Array.from(el.children)) this.markOutside(child, spare);
      return;
    }
    el.setAttribute('inert', '');
    this.marked.push(el);
  }
}
