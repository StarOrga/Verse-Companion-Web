import { Injectable, Signal, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { RoleService } from '../../auth/role.service';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { toErrorKey } from '../../core/describe-error';
import type { DeclineReasonId } from '../../admin/feedback/feedback.types';
import type { ComposerPayload } from '../../admin/feedback/feedback-composer.component';
import { ComposerSeed, FeedbackComposerSeedService } from '../feedback-composer-seed.service';
import { FeedbackSpot } from '../feedback-context';
import { FeedbackContextService } from '../feedback-context.service';
import { DraftEntry, FeedbackDraftService } from '../feedback-draft.service';
import { draftScopes, isEmptyDraft, isPinScope } from '../feedback-draft.types';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { PageScreenshotService, afterPaintIdle } from '../page-screenshot.service';
import { UserFeedbackService } from '../user-feedback.service';
import { logWarn } from '../../core/log';
import { ClipboardImage, firstPicture, orNullAfter, readClipboardImage } from './clipboard-offer';
import { feedbackErrorKey } from './dock-errors';
import { DockPin, pinEventState, pinsOnPage, routePath, sameRoutePath } from './dock-pins';
import { PANEL_PARAM, PageTile, PanelStation, PanelTopic, TopicLink, linkedTopic, ownTopics, panelPins, pinOf, placeOf, stackOf, stationTopics, topicLink } from './panel-topics';
import { spotOf } from './pin-placement';
import { SpotJump, jumpAfter } from './spot-jump';
import { TurnGroup, TurnPeople, nextTurnGroup, turnGroups } from './turn-groups';

/** A clipboard read longer than this waits on the browser's permission prompt: sending stops waiting for it (#531). */
const CLIPBOARD_PROMPT_MS = 800;
/** A permission prompt left unanswered this long counts as a no: the page screenshot is taken after all. */
const CLIPBOARD_GIVE_UP_MS = 20000;

/** What the dock is doing right now. */
export type DockMode = 'idle' | 'aiming';

/** What the bar's switch shows: the pins on this page, the topics, or every page with topics. */
export type DockView = 'pins' | 'topics' | 'pages';

/** Where the panel's topics come from when they are not the person's own (an admin: the board). */
export interface TopicSource {
  topics: Signal<readonly PanelTopic[]>;
  loaded: Signal<boolean>;
  /** An i18n error key while the last read failed. */
  error: Signal<string | null>;
  /** Whose groups „Du bist dran“ steps through, with or without topics (#553). */
  people: Signal<TurnPeople>;
  refresh: () => void;
}

/**
 * The open bubble. A text bubble carries its scope and spot itself; the stored
 * row only exists once the composer stages its first value, and it is never a
 * pin or a list entry (#480).
 */
export interface OpenBubble {
  /** `text:<scope>`. */
  pinId: string;
  scope: string;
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

/** The note form of a topic's card, handed over when the topic opens in its other place (panel card, bubble at the pin). */
export interface CardNote {
  topicId: string;
  form: 'decline' | 'reopen' | 'comment' | 'answer';
  text: string;
  reason: DeclineReasonId | null;
}

/**
 * State of "Feedback am Ort" (A1, A7, A8, A10) — one root service so the dock,
 * the crosshair, the pins, the bubble and the panel agree without inputs
 * threaded through the shell.
 *
 * Pins only show while the dock is expanded (r2-pins = dock): all of them in
 * the pins view (a clicked one opens its topic in a bubble there, #554), in the
 * topics view the one of the card on show. They are the panel's topics: `my_feedback` via `UserFeedbackService`, an admin's the board.
 *
 * UNSENT TEXT IS CARRIED, NEVER A DRAFT (#480). The text bubble's composer
 * writes to one `user:pin:<uuid>` scope per bubble session. Re-aiming (the
 * crosshair, Ctrl+Alt+click, „Melden“) moves that same scope to the new spot
 * and another page docks the bubble — the text goes along. Closing the bubble
 * (✕, Escape, a click beside it, folding the dock, opening a topic or a view of
 * the panel) drops the text and offers an undo toast; only once that window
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
  private readonly contexts = inject(FeedbackContextService);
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
  /** The view the switch stands on; read {@link shownView}, which drops a pins view without pins. */
  private readonly view = signal<DockView | null>(null);
  /** The active tab of the topics view. */
  readonly station = signal<PanelStation>('turn');
  /** The card in front of the stack, and the place it had (a settled card hands its place on). */
  private readonly card = signal<{ id: string | null; index: number }>({ id: null, index: 0 });
  /** A topic opened from a list (or its pin) outside the stack. */
  readonly detailId = signal<string | null>(null);
  /** The card on show fills the screen. */
  private readonly grown = signal(false);
  /** The step the pages view is narrowed to (#484); null = every page with open topics. */
  readonly pageStation = signal<PanelStation | null>(null);
  /** Steps switched off in the pins view's filter line. */
  readonly hiddenStations = signal<ReadonlySet<PanelStation>>(new Set());
  /** „Hingehen“ (#549) or a page tile (#554): the topic on its way to its spot, until the spot was pointed out. */
  private readonly jump = signal<SpotJump | null>(null);
  /** The jump once the router shows its page: the pins layer looks for the spot and points it out. */
  readonly arrivedJump = computed(() => {
    const jump = this.jump();
    return jump?.page != null ? jump : null;
  });
  /** The topic whose spot the last jump did not find on its page. */
  readonly lostSpot = signal<string | null>(null);
  /**
   * The topic the pins view was opened for or whose pin was clicked (#554): its pin shows whatever its step, `open` =
   * its bubble too. `page`: the path it lies on, where the way there ended; null while the page is still loading.
   */
  private readonly at = signal<{ topicId: string; page: string | null; open: boolean } | null>(null);
  /** The topic of a `?feedback=` link until its card is up: in a new tab the topics are still loading. */
  private readonly linked = signal<string | null>(null);
  /** The panel was opened as a topic's own place (#561): it blinks once, like a spot; the animation's end clears it. */
  readonly pointed = signal(false);
  /** A note half written on a topic's card, for the card that takes over. */
  readonly note = signal<CardNote | null>(null);
  /** The topic opened last (null after a fresh pick): the board link preselects it when no card shows (#474). */
  readonly lastTopicId = signal<string | null>(null);
  /** Taking the page screenshot for a fresh pick. */
  readonly capturing = signal(false);
  /** The page screenshot of the last pick failed: its `errors.*` key, shown in the bubble (#488). */
  readonly captureError = signal<string | null>(null);
  /**
   * Bumped by every pick: the bubble puts the caret in its text box — also when it was
   * already open (a re-aim keeps the composer mounted) and also when the picked
   * element, a link above all, pulls focus back after the Ctrl+Alt+click (#487).
   */
  readonly focusTick = signal(0);
  /**
   * #531: an image the clipboard held when the bubble opened, offered instead of the
   * automatic page screenshot. The bubble asks whether to attach it; `url` is its thumbnail.
   */
  readonly clipboardOffer = signal<{ scope: string; image: ClipboardImage; url: string } | null>(null);
  /** Clipboard images turned down this session: never offered again. */
  private readonly dismissedClips = new Set<string>();
  /** Clipboard images attached, per draft scope: a re-aim neither offers them twice nor adds a screenshot. */
  private readonly attachedClips = new Map<string, Set<string>>();
  /** Counts the picks: one overtaken by a newer pick while it waited leaves the bubble to that one. */
  private pickRun = 0;

  private readonly board = signal<TopicSource | null>(null);
  /** Text left from an earlier session was looked for (once per session). */
  private carriedChecked = false;
  /** The text bubble while the crosshair is out: re-aiming moves it, cancelling brings it back. */
  private parked: OpenBubble | null = null;

  private readonly own = computed(() => ownTopics(this.feedback.topics()));
  /** Every topic of the panel: the board for an admin, the person's own ones otherwise. */
  readonly topics = computed<readonly PanelTopic[]>(() => this.board()?.topics() ?? this.own());
  readonly loaded = computed(() => this.board()?.loaded() ?? this.feedback.loaded());
  readonly error = computed(() => {
    const board = this.board();
    const err = board ? board.error() : this.feedback.error();
    return err ? feedbackErrorKey(err) : null;
  });
  /** What waits on this person. */
  readonly turn = computed(() => stationTopics(this.topics(), 'turn'));
  /** The steps of a repeated click on „Du bist dran“ (#539, #553), also the groups nothing waits from. Empty on a person's own topics. */
  readonly turnGroups = computed(() => {
    const board = this.board();
    return board ? turnGroups(this.turn(), board.people()) : [];
  });
  /** The group the stack is narrowed to; null = everyone. It stays when its last topic is settled; a group that leaves the ring gives way to everyone. */
  private readonly turnGroupKey = linkedSignal<TurnGroup[], string | null>({
    source: this.turnGroups,
    computation: (groups, before) => (groups.some((g) => g.key === before?.value) ? (before?.value ?? null) : null),
  });
  readonly turnGroup = computed(() => this.turnGroups().find((g) => g.key === this.turnGroupKey()) ?? null);
  /** What the next click on the open tab shows (null = everyone). */
  readonly nextTurnGroup = computed(() => nextTurnGroup(this.turnGroups(), this.turnGroupKey()));
  /** The stack of „Du bist dran“: what waits, narrowed to the group. */
  readonly turnStack = computed(() => {
    const key = this.turnGroupKey();
    return key ? this.turn().filter((t) => t.filer?.key === key) : this.turn();
  });
  /** Questions about the person's own feedback: the folded launcher's badge (R5). */
  readonly ownWaiting = computed(() => this.own().filter((t) => t.state === 'waiting').length);

  /** Every pin: the panel's open topics. */
  readonly pins = computed<DockPin[]>(() => panelPins(this.topics()));
  /** The topic of {@link at}, while its page is on screen. */
  private readonly atTopic = computed(() => {
    const at = this.at();
    return at?.page && at.page === routePath(this.route()) ? (this.topics().find((t) => t.id === at.topicId) ?? null) : null;
  });
  readonly pagePins = computed(() => {
    const pins = pinsOnPage(this.pins(), this.route());
    const topic = this.atTopic();
    // Also a finished topic, and one whose old address now leads to this page.
    return topic && !pins.some((p) => p.topicId === topic.id) ? [...pins, pinOf(topic)] : pins;
  });
  /** Topics hang on this page: only then the bar offers „Nadeln“. */
  readonly hasPins = computed(() => this.pagePins().length > 0);
  readonly shownView = computed<DockView | null>(() => {
    const view = this.view();
    return !this.expanded() || (view === 'pins' && !this.hasPins()) ? null : view;
  });

  private readonly stack = computed(() => stackOf(this.turnStack(), this.card(), 3));
  readonly front = computed(() => this.stack().front);
  readonly behind = computed(() => this.stack().behind);
  readonly detail = computed(() => {
    const id = this.detailId();
    return id ? (this.topics().find((t) => t.id === id) ?? null) : null;
  });
  /** The topic whose card is on show, if any. */
  readonly shownTopic = computed(() => {
    if (this.shownView() !== 'topics') return null;
    return this.station() === 'turn' ? this.front() : this.detail();
  });
  readonly large = computed(() => this.grown() && !!this.shownTopic());
  /** The topic whose bubble stands open at its pin. */
  readonly spotTopic = computed(() => (this.shownView() === 'pins' && this.at()?.open ? this.atTopic() : null));
  /**
   * The pins to draw: all of the page in the pins view (minus the steps filtered out), in the topics
   * view the one on the card.
   */
  readonly shownPins = computed<DockPin[]>(() => {
    if (!this.expanded()) return [];
    const view = this.shownView();
    const hidden = this.hiddenStations();
    const shown = this.shownTopic()?.id;
    return this.pagePins().filter((p) => (view === 'pins' ? !hidden.has(p.station) || p.topicId === this.spotTopic()?.id : !!shown && p.topicId === shown));
  });

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      const jump = this.jump();
      if (!jump) return;
      const next = jumpAfter(jump, e);
      this.jump.set(next);
      if (jump.page !== null) return;
      if (next?.page != null) this.at.update((at) => at && { ...at, page: next.page });
      // The page did not open (refused, failed): back to where the reader came from.
      else if (!next && !(e instanceof NavigationEnd)) {
        if (jump.bubble) this.openTopic(jump.topicId);
        else this.show('pages');
      }
    });
    effect(() => {
      const id = this.linked();
      if (!id || !this.topics().some((t) => t.id === id)) return;
      untracked(() => {
        this.openTopic(id);
        this.pointed.set(true);
      });
    });
  }

  /**
   * An address with `?feedback=<topic id>` (#561, the link of a topic about the panel itself): the panel unfolds on that
   * topic's card. Taken once, the address loses it, so the same link works again on the page it leads to.
   */
  takeLink(): void {
    const id = linkedTopic(this.route());
    if (!id) return;
    void this.router.navigate([], { queryParams: { [PANEL_PARAM]: null }, queryParamsHandling: 'merge', preserveFragment: true, replaceUrl: true });
    if (!this.topics().some((t) => t.id === id)) this.show('topics');
    this.linked.set(id);
  }

  /** An admin dock feeds the panel from the board; null = the person's own topics. */
  setTopicSource(source: TopicSource | null): void {
    this.board.set(source);
  }

  refresh(): void {
    const board = this.board();
    if (board) board.refresh();
    else void this.feedback.refresh();
  }

  pin(id: string): DockPin | null {
    return this.pins().find((p) => p.id === id) ?? null;
  }

  /** Unfold the dock. `view`: what the switch stands on, the launcher starts with this page's pins. */
  async expand(view: DockView | null = null): Promise<void> {
    if (!this.expanded()) this.view.set(view);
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
   * It takes the panel's place above the bar; while topics or pages are on show
   * it waits for the next unfold.
   */
  private reopenCarried(): void {
    // A failed read says nothing about left text: look again at the next unfold.
    if (!this.drafts.loaded()) return;
    if (this.carriedChecked || this.bubble() || this.parked || this.mode() === 'aiming') return;
    const view = this.shownView();
    if (!this.expanded() || view === 'topics' || view === 'pages') return;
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
    this.close();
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
    this.close();
    this.collapse();
  }

  // ---- The panel ----------------------------------------------------------------------------

  /** The bar's switch: the active view closes again. */
  toggleView(view: DockView): void {
    if (this.shownView() === view) this.close();
    else this.show(view);
  }

  show(view: DockView): void {
    void this.expand();
    // A crosshair still out gives its parked text back first, so closing offers it in the undo toast.
    this.cancelAim();
    this.collapse();
    this.leaveSpot();
    this.detailId.set(null);
    this.grown.set(false);
    this.turnGroupKey.set(null);
    // „Themen“ leads to what waits on this person; with nothing waiting the last tab stays.
    if (view === 'topics' && this.turn().length) this.station.set('turn');
    this.view.set(view);
    this.trackView(view);
  }

  close(): void {
    this.view.set(null);
    this.pageStation.set(null);
    this.turnGroupKey.set(null);
    this.detailId.set(null);
    this.grown.set(false);
    this.leaveSpot();
    this.lostSpot.set(null);
  }

  /** A tab of the topics view. „Du bist dran“ while it is open: the next group of authors (#539). */
  openStation(station: PanelStation): void {
    if (station === 'turn' && this.station() === 'turn' && this.shownView() === 'topics' && this.turnGroups().length) {
      this.stepTurnGroup();
      return;
    }
    this.leaveSpot();
    this.turnGroupKey.set(null);
    this.station.set(station);
    this.detailId.set(null);
    this.grown.set(false);
    this.view.set('topics');
    this.trackView('topics');
  }

  /** The next group comes up with its first card; after the last group everyone again. */
  private stepTurnGroup(): void {
    const next = this.nextTurnGroup();
    this.turnGroupKey.set(next?.key ?? null);
    this.card.set({ id: null, index: 0 });
    this.grown.set(false);
    // Only the kind of group: whose topics they are stays here.
    this.analytics.track('feedback:panel_view_select', { view: 'topics', station: 'turn', group: next?.kind ?? 'all' });
  }

  /** Bring a topic's card up: into the front of the stack, or as a card out of its list. */
  openTopic(id: string): void {
    const topic = this.topics().find((t) => t.id === id);
    if (!topic) return;
    void this.expand();
    this.cancelAim();
    this.collapse();
    this.leaveSpot();
    this.lastTopicId.set(id);
    this.station.set(topic.station);
    this.grown.set(false);
    // A drop or a card below stays inside the group; any other topic (a pin) shows among everyone's.
    if (!this.turnStack().some((t) => t.id === id)) this.turnGroupKey.set(null);
    if (topic.station === 'turn') {
      this.detailId.set(null);
      this.card.set({ id, index: this.turnStack().findIndex((t) => t.id === id) });
    } else {
      this.detailId.set(id);
    }
    this.view.set('topics');
  }

  /** „Später“: the next card comes forward. */
  nextCard(): void {
    const next = this.behind()[0];
    if (next) this.card.set({ id: next.id, index: this.turnStack().findIndex((t) => t.id === next.id) });
  }

  /** Escape: one step back, from the bubble at a pin to the pins, from the large card to the small one, to the list, to the closed bar. */
  back(): void {
    if (this.spotTopic()) this.closeSpot();
    else if (this.large()) this.grown.set(false);
    else if (this.detailId()) this.detailId.set(null);
    else this.close();
  }

  /**
   * Where a topic's link leads: its page in the mode it was filed in. On that page already, the mode stays as it is
   * (the pages read it only when they open). A topic without a stored page leads to the one its ship changed (#549).
   * One about the panel itself opens it there, on the topic's card (#561).
   */
  linkOf(topic: Pick<PanelTopic, 'id' | 'route' | 'shipRoute' | 'view' | 'panel'>): TopicLink | null {
    const place = placeOf(topic);
    const link = topicLink(place, sameRoutePath(place, this.route()) ? null : topic.view);
    return link && topic.panel ? { ...link, query: { ...link.query, [PANEL_PARAM]: topic.id } } : link;
  }

  /** A page tile: the pins view of its page, at the pin of the topic it leads to. */
  goToPage(tile: PageTile): void {
    if (this.goTo(tile.lead, false)) this.trackView('pins');
  }

  /**
   * „Hingehen“ on a topic (#549, #554): its page in the pins view, scrolled to the spot, with the topic's bubble open
   * there, so it can be decided on the spot. The link navigates; the pins layer does the rest once the page is there,
   * `takeLink` for a topic about the panel itself.
   */
  goToSpot(topicId: string): void {
    const topic = this.topics().find((t) => t.id === topicId);
    if (topic && (topic.panel || this.goTo(topic, true))) this.analytics.track('feedback:spot_open', { has_spot: !!topic.spot });
  }

  private goTo(topic: PanelTopic, bubble: boolean): boolean {
    const link = this.linkOf(topic);
    const route = placeOf(topic);
    if (!route || !link) return false;
    const target = this.router.serializeUrl(this.router.createUrlTree([link.path], { queryParams: link.query }));
    // Already there: the router skips the navigation.
    const page = target === this.router.url ? routePath(this.router.url) : null;
    this.close();
    this.lastTopicId.set(topic.id);
    this.hiddenStations.set(new Set());
    this.at.set({ topicId: topic.id, page, open: bubble });
    this.jump.set({ topicId: topic.id, route, spot: topic.spot, page, redirecting: false, bubble });
    this.view.set('pins');
    return true;
  }

  /** The spot was pointed out, or the reader does something else. */
  endJump(): void {
    this.jump.set(null);
  }

  /** The bubble at the pin closes, the pins stay. */
  closeSpot(): void {
    this.endJump();
    this.at.update((at) => at && { ...at, open: false });
  }

  private leaveSpot(): void {
    this.endJump();
    this.at.set(null);
    this.linked.set(null);
    this.pointed.set(false);
  }

  toggleLarge(): void {
    this.grown.update((on) => !on);
  }

  /** A tab in the pages view: only the pages with topics of that step; the same tab again shows all. */
  togglePageStation(station: PanelStation | null): void {
    const next = station === this.pageStation() ? null : station;
    this.pageStation.set(next);
    this.analytics.track('feedback:panel_view_select', next ? { view: 'pages', station: next } : { view: 'pages' });
  }

  toggleStation(station: PanelStation): void {
    this.hiddenStations.update((cur) => {
      const next = new Set(cur);
      if (!next.delete(station)) next.add(station);
      return next;
    });
  }

  private trackView(view: DockView): void {
    this.analytics.track('feedback:panel_view_select', view === 'topics' ? { view, station: this.station() } : { view });
  }

  /** The crosshair: an open text bubble steps aside and follows to the spot that is picked next. */
  startAim(): void {
    void this.expand();
    const b = this.bubble();
    if (b) {
      this.parked = b;
      void this.drafts.flush(b.scope);
      this.bubble.set(null);
    }
    this.close();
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
   * Another page (#480): the text bubble goes along — it stands on the dock and
   * still names the spot it was written for. A crosshair still out is put away.
   */
  followRoute(): void {
    if (this.mode() === 'aiming') this.cancelAim();
    const b = this.bubble();
    if (b) this.bubble.set({ ...b, anchor: null, docked: true });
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
   * Only sending waits for the picture (the bubble binds `capturing` to the
   * composer's `busy`); the field is focused and typeable from the first frame
   * (#490, design-system.md rule 11).
   *
   * `via`: the crosshair, „Ganze Seite“ / „Melden“ (the page as a whole), or an
   * Ctrl+Alt+click straight on the page (the capture gesture, no crosshair
   * step). `anchor`: where the bubble points; defaults to the element, „Melden“
   * passes its own button so the bubble rises out of the dock. A pick of the
   * whole page (`via: 'page'`) stands the bubble on the dock (`docked`). An
   * open (or parked) text bubble is RE-AIMED: its text moves to the new spot,
   * nothing is lost (#480); a new page screenshot joins its attachments.
   *
   * `seed`: text a page hands over with the pick (`via: 'finding'`, the telemetry
   * page's „In Feedback umwandeln“, #487); it goes into the bubble's box, editable,
   * and the page screenshot joins it as an attachment.
   *
   * #531: an image already in the clipboard replaces the automatic page screenshot:
   * the bubble offers it and asks whether to attach it (`clipboardOffer`). It is read
   * only where the browser allows it without its own popup (`readClipboardImage`);
   * no image, no permission or an image turned down → the page screenshot as
   * before. The composer's camera tile still takes one by hand. The browser's
   * permission prompt (Chromium, once) holds back neither sending nor, left
   * unanswered, the screenshot for good.
   */
  async pick(
    el: Element,
    label: string,
    via: 'aim' | 'modifier_click' | 'page' | 'finding' = 'aim',
    anchor: Element | null = el,
    seed: ComposerSeed | null = null,
  ): Promise<void> {
    const run = ++this.pickRun;
    this.mode.set('idle');
    // Read now, inside the click: a permission prompt needs the gesture that opened the bubble.
    const gesture = navigator.userActivation?.isActive ?? false;
    const clip = readClipboardImage(gesture).catch((err: unknown) => {
      logWarn('feedback-dock', 'clipboard image not read', err);
      return null;
    });
    this.dropClipboardOffer();
    const carried = this.bubble() ?? this.parked;
    this.parked = null;
    this.close();
    if (!this.expanded()) void this.expand();
    this.analytics.track('feedback:spot_select', { via });
    const scope = carried?.scope ?? draftScopes.userPin(crypto.randomUUID());
    const route = this.route();
    // The β switches and the page's modes go with the spot: the review capture opens the page in the same view (#464).
    const spot = this.contexts.mark(spotOf(el, label, window, this.beta.state()));
    this.drafts.placePin(scope, route, spot);
    this.lastTopicId.set(null);
    this.bubble.set({ pinId: `text:${scope}`, scope, spot, route, anchor, docked: via === 'page' });
    if (seed) this.seeds.plant(scope, seed);
    this.focusTick.update((n) => n + 1);
    this.capturing.set(true);
    this.captureError.set(null);
    try {
      await afterPaintIdle();
      const prompting = setTimeout(() => {
        if (run === this.pickRun) this.capturing.set(false);
      }, CLIPBOARD_PROMPT_MS);
      const image = await orNullAfter(clip, CLIPBOARD_GIVE_UP_MS).finally(() => clearTimeout(prompting));
      // Overtaken by a newer pick, or closed or sent while the prompt was up: no bubble left to ask in or
      // to take a picture for. One parked under the crosshair comes back and still counts.
      if (run !== this.pickRun || (this.bubble() ?? this.parked)?.scope !== scope) return;
      const seen = { dismissed: this.dismissedClips, attached: this.attachedClips.get(scope) ?? new Set<string>() };
      const first = firstPicture(image?.hash ?? null, seen);
      if (image && first === 'offer') this.clipboardOffer.set({ scope, image, url: URL.createObjectURL(image.file) });
      if (first !== 'screenshot') return;
      this.capturing.set(true);
      const shot = await this.screenshots.capture();
      this.attachSeed(scope, shot);
    } catch (err) {
      // The bubble stays without the picture and says so (#488); the composer's camera tile can still take it.
      const key = toErrorKey('feedback-dock', 'page screenshot', err);
      if (run === this.pickRun) this.captureError.set(key);
    } finally {
      if (run === this.pickRun) this.capturing.set(false);
    }
  }

  /** #531: attach the offered clipboard image to its bubble's composer (which takes focus back with it). */
  acceptClipboardOffer(): void {
    const offer = this.clipboardOffer();
    if (!offer) return;
    this.clipboardPasted();
    this.attachSeed(offer.scope, offer.image.file);
    this.analytics.track('feedback:clipboard_offer_answer', { answer: 'attach' });
  }

  /** #531: the clipboard image is not wanted; it is not offered again this session. */
  dismissClipboardOffer(): void {
    const offer = this.clipboardOffer();
    if (!offer) return;
    this.dismissedClips.add(offer.image.hash);
    this.dropClipboardOffer();
    // The pressed button is gone with the question: the caret goes back into the text box.
    this.focusTick.update((n) => n + 1);
    this.analytics.track('feedback:clipboard_offer_answer', { answer: 'dismiss' });
  }

  /** #531: the offered image is in the composer (accepted here, or pasted there by hand): the question goes. */
  clipboardPasted(): void {
    const offer = this.clipboardOffer();
    if (!offer) return;
    const attached = this.attachedClips.get(offer.scope) ?? new Set<string>();
    attached.add(offer.image.hash);
    this.attachedClips.set(offer.scope, attached);
    this.dropClipboardOffer();
  }

  private dropClipboardOffer(): void {
    const offer = this.clipboardOffer();
    if (!offer) return;
    URL.revokeObjectURL(offer.url);
    this.clipboardOffer.set(null);
  }

  /** A seed the composer has not taken yet (it mounts after the bubble) keeps its text: the file joins it. */
  private attachSeed(scope: string, file: File): void {
    const waiting = this.seeds.take(scope);
    this.seeds.plant(scope, { ...waiting, body: waiting?.body ?? '', files: [...(waiting?.files ?? []), file] });
  }

  /**
   * „Melden“ (#463): the text box for the page as a whole, open and focused at
   * once. Pointing at a spot stays one step away: the crosshair button beside
   * it, or Ctrl+Alt+click on the spot.
   */
  report(label: string, anchor: Element | null): Promise<void> {
    const main = document.querySelector('main, [role="main"]') ?? document.body;
    return this.pick(main, label, 'page', anchor);
  }

  /** A pin was clicked: in the pins view its bubble opens there (again: closes), beside a card that card comes up. */
  openPin(pin: DockPin): void {
    if (this.spotTopic()?.id === pin.topicId) return this.closeSpot();
    this.analytics.track('feedback:pin_open', { state: pinEventState(pin.state) });
    if (this.shownView() !== 'pins') return this.openTopic(pin.topicId);
    this.cancelAim();
    this.collapse();
    this.endJump();
    this.lastTopicId.set(pin.topicId);
    this.at.set({ topicId: pin.topicId, page: routePath(this.route()), open: true });
  }

  /**
   * Close the bubble (✕, Escape, a click beside it, folding the dock, the panel). Unsent
   * text leaves the composer at once and the undo toast offers it back (#480);
   * its uploads are removed only when that window has closed. A bubble holding
   * nothing but its automatic page screenshot just goes.
   */
  collapse(): void {
    const b = this.bubble();
    this.bubble.set(null);
    this.dropClipboardOffer();
    if (!b) return;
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
    if (open?.scope !== entry.scope) this.dropClipboardOffer();
    const other = open && open.scope !== entry.scope ? this.drafts.entry(open.scope) : null;
    if (other && open) {
      void this.drafts.release(open.scope);
      this.drafts.restore(isEmptyDraft(other.body, other.images) ? entry : joinTexts(entry, [other]));
    } else {
      this.drafts.restore(entry);
    }
    this.close();
    if (!this.expanded()) void this.expand();
    this.bubble.set(onPage({ ...was, route: entry.route ?? was.route, spot: entry.spot ?? was.spot }));
  }

  /**
   * Send the bubble's text as a topic (A6): the context is captured now, with
   * the pin's own route and spot, and written as columns with the topic.
   */
  async submit(bubble: OpenBubble, payload: ComposerPayload): Promise<boolean> {
    const ctx = this.contexts.of(bubble);
    const ok = await this.feedback.submitAtSpot(payload, ctx, this.roles.isAdmin());
    // A page that shows "already a topic" (telemetry) looks again, as after a topic from the board (#533).
    if (ok) this.seeds.noteCreated();
    if (ok && this.bubble()?.pinId === bubble.pinId) {
      this.bubble.set(null);
      this.dropClipboardOffer();
    }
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
