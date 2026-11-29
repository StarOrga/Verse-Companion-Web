import { DestroyRef, Directive, ElementRef, Renderer2, afterNextRender, computed, effect, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import {
  HEARTBEAT_POLL_MS,
  HeartbeatState,
  RoutineHeartbeatService,
  noteKey,
  relativeFromNow,
} from './routine-heartbeat.service';
import { LocaleService } from '../../core/locale/locale.service';
import { RoutineTintPrefsService } from './routine-tint-prefs.service';

/** Where the accessible name belongs: the host itself or the heading inside it. */
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6, [role="heading"]';
/** Marker class the global tint rules hang off (see `src/styles.scss`). */
const TINT_CLASS = 'sc-routine-tint';
/** State → modifier class. `unknown` deliberately has none: grey is the resting look. */
const STATE_CLASS: Record<HeartbeatState, string | null> = {
  online: 'is-online',
  running: 'is-running',
  paused: 'is-paused',
  offline: 'is-offline',
  unknown: null,
};
/**
 * The opt-in two-colour palette (feedback #338, `RoutineTintPrefsService`):
 * green while the routine is up or working on something, red while nothing is
 * being worked on — the yes/no the first cut of a7573f0e gave. Only the colour
 * collapses; the tooltip and aria-label still name the exact state.
 */
const BINARY_STATE_CLASS: Record<HeartbeatState, string | null> = {
  online: 'is-online',
  running: 'is-online',
  paused: 'is-offline',
  offline: 'is-offline',
  unknown: null,
};

/**
 * "Is the dev PC reachable?" painted onto the feedback panel's own title
 * (feedback a7573f0e).
 *
 * The first cut of this feature was a separate line — a dot plus the words
 * "Dev-PC erreichbar" above the view switch. The admin sent it back: *"Es soll
 * nicht stehen 'Dev PC erreichbar' sondern nur der Titel oben 'Feedback' soll
 * grün oder Rot markiert sein, also nichts stark Offensichtliches sondern was
 * dezentes aber bemerkbares"*. So the signal moved into the heading itself and
 * lost its own real estate: nothing new appears on screen, an existing word
 * just changes colour.
 *
 * That is why this is a directive and not a component. It owns no markup of its
 * own — it decorates whichever element already says "Feedback" (the FAB panel
 * head when docked or maximized, the `<h1>` on the full board page), so the
 * states render identically in all places without any of them growing a status
 * row.
 *
 * **The directive adds no text node, ever.** The round after that one shipped a
 * visually hidden `<span>` inside the title, and it turned up on screen as a
 * prefix — the heading read "(DEV-PC ERREICHBAR)Feedback" instead of a tinted
 * "Feedback", which is exactly the line the admin had just asked us to remove.
 * The state rides on `aria-label` plus the app tooltip: both are genuine
 * non-colour carriers, and neither can ever leak into the layout, whatever CSS
 * does or fails to load (the tooltip is a CDK overlay, never a child node).
 *
 * Since the 2026-09-13 concept the tooltip is also the honest availability
 * sentence (option 2d): whenever the routine is not simply online, it says in
 * words that the routine only runs while the dev PC is up, shows the last
 * run's note, and names the moment it last checked in — so "why is nothing
 * happening?" is answered on hover, not by asking in chat. The tooltip is the
 * app's own `[scTooltip]` (the host binds it to `detail()` via the export, never
 * a native `title`): it portals its bubble into an overlay, so the "no text
 * node" rule above keeps holding.
 *
 * `scRoutineStatus` takes the translation key of that title as a plain static
 * attribute value (`scRoutineStatus="feedbackFab.title"`) so the accessible
 * name can stay "Feedback — Dev-PC erreichbar" instead of collapsing to the
 * state alone. The aria-label goes on the heading itself: the host when it is a
 * heading, otherwise the heading inside it (`<sc-page-header>` renders its own
 * `<h1>`), so it is never parked on a generic wrapper that screen readers skip. Static, not a binding, on purpose: the attribute has to survive
 * into the DOM because the global tint rules select on it.
 */
@Directive({
  selector: '[scRoutineStatus]',
  standalone: true,
  // `#rs="scRoutineStatus"` + `[scTooltip]="rs.detail()"` on the host feeds the app tooltip.
  exportAs: 'scRoutineStatus',
})
export class RoutineStatusDirective {
  /** i18n key of the title we decorate, so the accessible name keeps it. */
  readonly titleKey = input('', { alias: 'scRoutineStatus' });

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly renderer = inject(Renderer2);
  private readonly heartbeat = inject(RoutineHeartbeatService);
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LocaleService);
  private readonly tintPrefs = inject(RoutineTintPrefsService);
  /** Re-runs the wording when the UI language flips (board-wide pattern). */
  private readonly langChange = toSignal(this.translate.onLangChange, { initialValue: null });

  /**
   * The hover text: headline, the last run's note and, when the routine is not
   * plainly working, the availability sentence. Bound to `[scTooltip]` by the host
   * (`#rs="scRoutineStatus"`); empty means no bubble.
   */
  readonly detail = computed(() => {
    const state = this.heartbeat.state();
    this.langChange();
    // Resolved language + region (feedback 38b3d25a), not the bare ngx-translate
    // tag - the region decides the relative-time wording just like the date order.
    const locale = this.locale.intlLocale();
    const when = relativeFromNow(this.heartbeat.lastSeen(), this.heartbeat.checkedAt(), locale);
    // No usable timestamp means we cannot name a moment - fall back to the
    // neutral sentence rather than printing one with a hole in it.
    const headline =
      state === 'unknown' || !when
        ? this.translate.instant('adminFeedback.heartbeat.unknownTitle')
        : this.translate.instant(`adminFeedback.heartbeat.${state}Title`, { time: when });
    // The last run's note, translated when it is one of the gate's keys and
    // shown as-is otherwise; nothing when there is none.
    const rawNote = this.heartbeat.note();
    const mapped = noteKey(rawNote);
    const noteText = mapped ? this.translate.instant(mapped.key, mapped.params) : (rawNote ?? '');
    // The availability sentence only when the routine is not plainly working
    // - an online routine needs no disclaimer, a quiet one owes one.
    const availability =
      state === 'online' || state === 'running'
        ? ''
        : this.translate.instant('adminFeedback.heartbeat.availability');
    return [headline, noteText, availability].filter((s) => !!s).join(' \u00b7 ');
  });

  /** "Feedback - Dev PC reachable"; without a key only the state, never a silent rename to nothing. */
  readonly label = computed(() => {
    const state = this.heartbeat.state();
    this.langChange();
    const wording = this.translate.instant(`adminFeedback.heartbeat.${state}`);
    const key = this.titleKey();
    return key
      ? this.translate.instant('adminFeedback.heartbeat.ariaLabel', { title: this.translate.instant(key), state: wording })
      : wording;
  });

  private labelTarget: HTMLElement | null = null;

  private applyLabel(label: string): void {
    const host = this.el.nativeElement;
    const heading = host.matches(HEADING_SELECTOR) ? host : host.querySelector<HTMLElement>(HEADING_SELECTOR);
    const target = heading ?? host;
    if (this.labelTarget && this.labelTarget !== target) this.renderer.removeAttribute(this.labelTarget, 'aria-label');
    this.labelTarget = target;
    this.renderer.setAttribute(target, 'aria-label', label);
  }

  constructor() {
    const destroyRef = inject(DestroyRef);
    const host = this.el.nativeElement;
    this.renderer.addClass(host, TINT_CLASS);

    effect(() => {
      const state = this.heartbeat.state();
      for (const cls of Object.values(STATE_CLASS)) {
        if (cls) this.renderer.removeClass(host, cls);
      }
      const active = (this.tintPrefs.binary() ? BINARY_STATE_CLASS : STATE_CLASS)[state];
      if (active) this.renderer.addClass(host, active);
    });

    // The accessible name: on the heading (see above). A child heading such as
    // <sc-page-header>'s <h1> may render after this directive's first run, so
    // the name is applied again once the view has rendered.
    effect(() => this.applyLabel(this.label()));
    afterNextRender(() => this.applyLabel(this.label()));

    void this.heartbeat.refresh();
    // The directive only lives while the panel is mounted, so its lifetime IS
    // the "while open" the polling is scoped to.
    if (typeof window !== 'undefined') {
      const id = window.setInterval(() => void this.heartbeat.refresh(), HEARTBEAT_POLL_MS);
      destroyRef.onDestroy(() => window.clearInterval(id));
    }
  }
}
