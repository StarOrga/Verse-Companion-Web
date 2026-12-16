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
import { FeedbackDraftService } from '../feedback-draft.service';
import { draftScopes } from '../feedback-draft.types';
import { PageScreenshotService, afterPaintIdle } from '../page-screenshot.service';
import { UserFeedbackService } from '../user-feedback.service';
import {
  DockPin,
  OverviewFilter,
  OverviewScope,
  dockCounts,
  draftPins,
  pinEventState,
  pinsOnPage,
  topicPins,
} from './dock-pins';
import { spotOf } from './pin-placement';

/** What the dock is doing right now. */
export type DockMode = 'idle' | 'aiming';

/**
 * The open bubble. A new pick carries its scope and spot itself: the draft row
 * (and with it the pin) only exists once the composer stages its first value.
 */
export interface OpenBubble {
  /** `draft:<scope>` for drafts (new or restored), `topic:<id>` for an own topic. */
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
   * pointing at an element (#463).
   */
  docked?: boolean;
  fresh: boolean;
}

/**
 * State of "Feedback am Ort" (A1, A7, A8, A10) — one root service so the dock,
 * the crosshair, the pins, the bubble and the sheet agree without inputs
 * threaded through the shell.
 *
 * Pins only show while the dock is expanded (r2-pins = dock). Drafts are the
 * account-bound `user:pin:<uuid>` rows of `FeedbackDraftService`, so they come
 * back on every device; topics come from `my_feedback` via `UserFeedbackService`.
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
  private restoreTracked = false;

  /** Every pin this person has: drafts, own topics, and (admins) the admin source. */
  readonly pins = computed<DockPin[]>(() => [
    ...draftPins(this.drafts.entries().values()),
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
    if (!this.restoreTracked) {
      this.restoreTracked = true;
      const count = draftPins(this.drafts.entries().values()).length;
      if (count > 0) this.analytics.track('feedback:draft_restore', { count });
    }
  }

  minimize(): void {
    this.expanded.set(false);
    this.mode.set('idle');
    this.overviewOpen.set(false);
    this.collapse();
  }

  startAim(): void {
    void this.expand();
    this.collapse();
    this.overviewOpen.set(false);
    this.mode.set('aiming');
  }

  cancelAim(): void {
    this.mode.set('idle');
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
   * whole page (`via: 'page'`) stands the bubble on the dock (`docked`). A
   * bubble already open folds into its pin first, and the dock unfolds so the
   * new pin has its home.
   */
  async pick(
    el: Element,
    label: string,
    via: 'aim' | 'modifier_click' | 'page' = 'aim',
    anchor: Element | null = el,
  ): Promise<void> {
    this.mode.set('idle');
    this.collapse();
    this.overviewOpen.set(false);
    if (!this.expanded()) void this.expand();
    this.analytics.track('feedback:spot_select', { via });
    const scope = draftScopes.userPin(crypto.randomUUID());
    const route = this.route();
    // The β switches go with the spot: the review capture opens the page in the same view (#464).
    const spot = spotOf(el, label, window, this.beta.state());
    this.drafts.placePin(scope, route, spot);
    this.lastTopicId.set(null);
    this.bubble.set({ pinId: `draft:${scope}`, scope, spot, route, anchor, docked: via === 'page', fresh: true });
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

  /** Open a pin's bubble (A7 drafts, R4/R5 topics). Admin pins are routed by the dock to the admin slot. */
  openPin(pin: DockPin, anchor: Element | null): void {
    this.analytics.track('feedback:pin_open', { state: pinEventState(pin.state) });
    this.overviewOpen.set(false);
    this.lastTopicId.set(pin.topicId ?? null);
    this.bubble.set({
      pinId: pin.id,
      scope: pin.scope,
      topicId: pin.topicId,
      spot: pin.spot,
      route: pin.route ?? this.route(),
      anchor,
      fresh: false,
    });
  }

  /** Click away / ✕: the bubble folds into its draft pin; nothing typed is lost (A7). */
  collapse(): void {
    const b = this.bubble();
    if (b?.scope) void this.drafts.flush(b.scope);
    this.bubble.set(null);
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

  /** Discard a draft pin (A10 "Verwerfen"): row and its uploads go. */
  async discard(scope: string): Promise<void> {
    if (this.bubble()?.scope === scope) this.bubble.set(null);
    await this.drafts.discard(scope);
  }

  /**
   * Send the bubble's draft as a topic (A6): the context is captured now, with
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
