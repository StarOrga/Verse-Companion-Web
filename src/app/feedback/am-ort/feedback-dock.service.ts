import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { toSignal } from '@angular/core/rxjs-interop';
import { RoleService } from '../../auth/role.service';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { logWarn } from '../../core/log';
import type { ComposerPayload } from '../../admin/feedback/feedback-composer.component';
import { FeedbackAreaService } from '../feedback-area.service';
import { FeedbackComposerSeedService } from '../feedback-composer-seed.service';
import { FeedbackSpot, captureFeedbackContext } from '../feedback-context';
import { DraftEntry, FeedbackDraftService } from '../feedback-draft.service';
import { draftScopes, isEmptyDraft, isPinScope } from '../feedback-draft.types';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { PageScreenshotService, afterPaintIdle } from '../page-screenshot.service';
import { UserFeedbackService } from '../user-feedback.service';
import {
  DockPin,
  OverviewFilter,
  OverviewScope,
  dockCounts,
  pinEventState,
  pinsOnPage,
  topicPins,
} from './dock-pins';
import { spotOf } from './pin-placement';

/** What the dock is doing right now. */
export type DockMode = 'idle' | 'aiming';

/**
 * The open bubble. A text bubble carries its scope and spot itself; the stored
 * row only exists once the composer stages its first value, and it is never a
 * pin or a list entry (#480).
 */
export interface OpenBubble {
  /** `text:<scope>` for the text bubble, `topic:<id>` for an own topic. */
  pinId: string;
  scope?: string;
  topicId?: string;
  spot: FeedbackSpot | null;
  /** Route the pin belongs to; a submit sends this, not the page the user moved on to. */
  route: string;
  /** The element the bubble points at; null = page top / no element (bottom sheet on phones). */
  anchor: Element | null;
  /**
   * The topic is about the page as a whole („Melden“, „Ganze Seite“): the
   * bubble stands on the dock and rises out of the report button instead of
   * pointing at an element (#463). A text bubble whose element left the page
   * (another page, a re-render) stands there too.
   */
  docked?: boolean;
}

/**
 * State of "Feedback am Ort" (A1, A7, A8, A10) — one root service so the dock,
 * the crosshair, the pins, the bubble and the sheet agree without inputs
 * threaded through the shell.
 *
 * Pins only show while the dock is expanded (r2-pins = dock); they are the
 * person's topics from `my_feedback` via `UserFeedbackService` (and the admin
 * source).
 *
 * UNSENT TEXT IS CARRIED, NEVER A DRAFT (#480). The text bubble's composer
 * writes to one `user:pin:<uuid>` scope per bubble session. Re-aiming (the
 * crosshair, Alt/Ctrl+click, „Melden“) moves that same scope to the new spot
 * and another page docks the bubble — the text goes along. Closing the bubble
 * (✕, Escape, a click beside it, folding the dock, opening another topic or
 * the sheet) drops the text and offers an undo toast; only once that window
 * has closed are its uploads removed. The scope's row on the account survives a
 * reload: the next unfold of the dock reopens the bubble with it.
 */
@Injectable({ providedIn: 'root' })
export class FeedbackDockService {
  private readonly router = inject(Router);
  private readonly roles = inject(RoleService);
  private readonly drafts = inject(FeedbackDraftService);
  private readonly feedback = inject(UserFeedbackService);
  private readonly seeds = inject(FeedbackComposerSeedService);
  private readonly screenshots = inject(PageScreenshotService);
  private readonly areas = inject(FeedbackAreaService);
  private readonly analytics = inject(AnalyticsService);
  private readonly beta = inject(BetaService);
  private readonly undo = inject(UndoToastService);

  private readonly nav = toSignal(
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)),
    { initialValue: null },
  );
  /** The router URL (path + query) of the page under the dock. */
  readonly route = computed(() => this.nav()?.urlAfterRedirects ?? this.router.url);

  /** Dock expanded (true) or folded into its launcher button. */
  readonly expanded = signal(false);
  readonly mode = signal<DockMode>('idle');
  readonly bubble = signal<OpenBubble | null>(null);
  readonly overviewOpen = signal(false);
  /** "Nadeln zeigen" in the sheet. */
  readonly pinsShown = signal(true);
  readonly overviewScope = signal<OverviewScope>('page');
  readonly overviewFilter = signal<OverviewFilter>('all');
  /** A pin to open once its page has rendered ("Zur Stelle ↗", "Weiterschreiben ↗"). */
  readonly pendingOpen = signal<string | null>(null);
  /**
   * The topic whose bubble the person opened last (null after a fresh pick): the
   * sheet's "Feedback-Board ↗" link preselects it on the board (#474).
   */
  readonly lastTopicId = signal<string | null>(null);
  /** Taking the page screenshot for a fresh pick. */
  readonly capturing = signal(false);

  private readonly adminPins = signal<Signal<readonly DockPin[]> | null>(null);
  /** Text left from an earlier session was looked for (once per session). */
  private carriedChecked = false;
  /** The text bubble while the crosshair is out: re-aiming moves it, cancelling brings it back. */
  private parked: OpenBubble | null = null;

  /** Every pin this person has: own topics and (admins) the admin source. */
  readonly pins = computed<DockPin[]>(() => [
    ...topicPins(this.feedback.topics()),
    ...(this.adminPins()?.() ?? []),
  ]);
  readonly pagePins = computed(() => pinsOnPage(this.pins(), this.route()));
  readonly counts = computed(() => dockCounts(this.pins(), this.route()));
  /** A8: pins are drawn only while the dock is open, and only when the sheet's switch allows it. */
  readonly pinsVisible = computed(() => this.expanded() && this.pinsShown());

  /** Bundle R hands its admin pins in (see admin-slot.ts). */
  setAdminPins(source: Signal<readonly DockPin[]> | null): void {
    this.adminPins.set(source);
  }

  pin(id: string): DockPin | null {
    return this.pins().find((p) => p.id === id) ?? null;
  }

  async expand(): Promise<void> {
    this.expanded.set(true);
    if (!this.feedback.loaded()) void this.feedback.refresh();
    await this.drafts.ready();
    this.reopenCarried();
  }

  /**
   * Text that was never sent nor closed — the tab went away while it was being
   * typed, or the old draft pins from before #480 — comes back as ONE open
   * bubble: the newest row keeps its place, older ones are joined below its text
   * and their rows go (their uploads stay, the joined text still uses them).
   * Rows without text are only a page screenshot nobody wrote to: removed.
   */
  private reopenCarried(): void {
    if (this.carriedChecked || this.bubble() || this.parked || this.mode() === 'aiming') return;
    this.carriedChecked = true;
    const left = [...this.drafts.entries().values()]
      .filter((e) => isPinScope(e.scope))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    for (const e of left) {
      if (!e.body.trim()) void this.drafts.discard(e.scope);
    }
    const [keep, ...rest] = left.filter((e) => e.body.trim());
    if (!keep) return;
    if (rest.length > 0) {
      for (const r of rest) void this.drafts.release(r.scope);
      this.drafts.restore(joinTexts(keep, rest));
    }
    this.analytics.track('feedback:draft_restore', { count: 1 + rest.length });
    this.bubble.set({
      pinId: `text:${keep.scope}`,
      scope: keep.scope,
      spot: keep.spot ?? null,
      route: keep.route ?? this.route(),
      anchor: null,
      docked: true,
    });
  }

  minimize(): void {
    if (this.mode() === 'aiming') this.cancelAim();
    this.expanded.set(false);
    this.mode.set('idle');
    this.overviewOpen.set(false);
    this.collapse();
  }

  /** The crosshair: an open text bubble steps aside and follows to the spot that is picked next. */
  startAim(): void {
    void this.expand();
    const b = this.bubble();
    if (b?.scope) {
      this.parked = b;
      void this.drafts.flush(b.scope);
      this.bubble.set(null);
    } else {
      this.collapse();
    }
    this.overviewOpen.set(false);
    this.mode.set('aiming');
  }

  /** Crosshair off without a pick: the text bubble comes back where it was. */
  cancelAim(): void {
    this.mode.set('idle');
    const parked = this.parked;
    this.parked = null;
    if (parked && !this.bubble()) this.bubble.set(onPage(parked));
  }

  /**
   * Another page (#480): a text bubble goes along — it stands on the dock and
   * still names the spot it was written for. A topic bubble belongs to its page
   * and closes; a crosshair still out is put away.
   */
  followRoute(): void {
    if (this.mode() === 'aiming') this.cancelAim();
    const b = this.bubble();
    if (!b) return;
    if (!b.scope) {
      this.bubble.set(null);
      return;
    }
    this.bubble.set({ ...b, anchor: null, docked: true });
  }

  /**
   * The crosshair hit an element: mint a pin, fix its place on the account,
   * open the bubble at the element with its text box focused, and take the
   * page screenshot meanwhile (A3, attached automatically once it is ready,
   * removable in the composer).
   *
   * The bubble opens FIRST: waiting for the screenshot left nothing to type
   * into for seconds after „Melden“ (#463). The capture then waits for the
   * bubble's first paint and an idle moment, and slices its own long task
   * (`PageScreenshotService`), so typing keeps going while it runs. The bubble
   * is a child of the dock host, whose `data-sc-capture-hide` keeps it out of
   * the picture, and the composer takes the screenshot seed whenever it arrives.
   *
   * `via`: the crosshair, „Ganze Seite“ / „Melden“ (the page as a whole), or an
   * Alt/Ctrl+click straight on the page (the capture gesture, no crosshair
   * step). `anchor`: where the bubble points; defaults to the element, „Melden“
   * passes its own button so the bubble rises out of the dock. A pick of the
   * whole page (`via: 'page'`) stands the bubble on the dock (`docked`). An
   * open (or parked) text bubble is RE-AIMED: its text moves to the new spot,
   * nothing is lost (#480); a new page screenshot joins its attachments.
   */
  async pick(
    el: Element,
    label: string,
    via: 'aim' | 'modifier_click' | 'page' = 'aim',
    anchor: Element | null = el,
  ): Promise<void> {
    this.mode.set('idle');
    const open = this.bubble();
    const carried = open?.scope ? open : this.parked;
    this.parked = null;
    if (!carried) this.collapse();
    this.overviewOpen.set(false);
    if (!this.expanded()) void this.expand();
    this.analytics.track('feedback:spot_select', { via });
    const scope = carried?.scope ?? draftScopes.userPin(crypto.randomUUID());
    const route = this.route();
    // The β switches go with the spot: the review capture opens the page in the same view (#464).
    const spot = spotOf(el, label, window, this.beta.state());
    this.drafts.placePin(scope, route, spot);
    this.lastTopicId.set(null);
    this.bubble.set({ pinId: `text:${scope}`, scope, spot, route, anchor, docked: via === 'page' });
    this.capturing.set(true);
    try {
      await afterPaintIdle();
      const shot = await this.screenshots.capture();
      this.seeds.plant(scope, { body: '', files: [shot] });
    } catch (err) {
      // The bubble stays without the picture; the composer's camera tile can still take it.
      logWarn('feedback-dock', 'page screenshot failed', err);
    } finally {
      this.capturing.set(false);
    }
  }

  /**
   * „Melden“ (#463): the text box for the page as a whole, open and focused at
   * once. Pointing at a spot stays one step away: the crosshair button beside
   * it, or Alt/Ctrl+click on the spot.
   */
  report(label: string, anchor: Element | null): Promise<void> {
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    return this.pick(main, label, 'page', anchor);
  }

  /** Open a topic pin's bubble (R4/R5). Admin pins are routed by the dock to the admin slot. */
  openPin(pin: DockPin, anchor: Element | null): void {
    this.analytics.track('feedback:pin_open', { state: pinEventState(pin.state) });
    this.collapse();
    this.overviewOpen.set(false);
    this.lastTopicId.set(pin.topicId ?? null);
    this.bubble.set({
      pinId: pin.id,
      topicId: pin.topicId,
      spot: pin.spot,
      route: pin.route ?? this.route(),
      anchor,
    });
  }

  /**
   * Close the bubble (✕, Escape, a click beside it, folding the dock). Unsent
   * text leaves the composer at once and the undo toast offers it back (#480);
   * its uploads are removed only when that window has closed. A bubble holding
   * nothing but its automatic page screenshot just goes.
   */
  collapse(): void {
    const b = this.bubble();
    this.bubble.set(null);
    if (!b?.scope) return;
    const entry = this.drafts.entry(b.scope);
    if (!entry) return;
    if (!entry.body.trim()) {
      void this.drafts.discard(b.scope);
      return;
    }
    void this.drafts.release(b.scope);
    this.undo.offer({
      messageKey: 'feedbackDock.bubble.discarded',
      commit: () => this.drafts.removeUploads(entry.images),
      onUndo: () => this.bringBack(entry, b),
    });
  }

  /**
   * Undo of `collapse`: the text is back in its bubble. A text bubble opened in
   * the meantime is not lost either — its text joins below the restored one.
   */
  private bringBack(entry: DraftEntry, was: OpenBubble): void {
    if (this.mode() === 'aiming') this.cancelAim();
    const open = this.bubble();
    const other = open?.scope && open.scope !== entry.scope ? this.drafts.entry(open.scope) : null;
    if (other && open?.scope) {
      void this.drafts.release(open.scope);
      this.drafts.restore(isEmptyDraft(other.body, other.images) ? entry : joinTexts(entry, [other]));
    } else {
      this.drafts.restore(entry);
    }
    this.overviewOpen.set(false);
    if (!this.expanded()) void this.expand();
    this.bubble.set(onPage({ ...was, route: entry.route ?? was.route, spot: entry.spot ?? was.spot }));
  }

  openOverview(): void {
    void this.expand();
    this.collapse();
    this.mode.set('idle');
    this.overviewOpen.set(true);
    this.analytics.track('feedback:overview_open', { scope: this.overviewScope() });
  }

  closeOverview(): void {
    this.overviewOpen.set(false);
  }

  setOverviewScope(scope: OverviewScope): void {
    if (this.overviewScope() === scope) return;
    this.overviewScope.set(scope);
    this.analytics.track('feedback:overview_open', { scope });
  }

  /**
   * Send the bubble's text as a topic (A6): the context is captured now, with
   * the pin's own route and spot, and written as columns with the topic.
   */
  async submit(bubble: OpenBubble, payload: ComposerPayload): Promise<boolean> {
    const ctx = captureFeedbackContext(bubble.route, {
      view: this.areas.currentView(),
      spot: bubble.spot,
    });
    const ok = await this.feedback.submitAtSpot(payload, ctx, this.roles.isAdmin());
    if (ok && this.bubble()?.pinId === bubble.pinId) this.bubble.set(null);
    return ok;
  }
}

/** A bubble shown again: its element may be gone (another page, a re-render) — it then stands on the dock. */
function onPage(b: OpenBubble): OpenBubble {
  return b.anchor?.isConnected ? b : { ...b, anchor: null, docked: true };
}

/** One text out of several: `first` keeps its scope and place, the others follow below it, attachments joined. */
function joinTexts(first: DraftEntry, more: readonly DraftEntry[]): DraftEntry {
  const all = [first, ...more];
  return {
    ...first,
    body: all.map((e) => e.body.trim()).filter(Boolean).join('\n\n'),
    images: all.flatMap((e) => e.images),
  };
}
