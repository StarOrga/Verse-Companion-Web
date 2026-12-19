import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { UpcomingShip, UpcomingShipsService } from '../codex/upcoming-ships.service';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { PATH_ICONS } from '../shared/item-path/path-icons';
import { PatchNewShipsService } from './patch-new-ships.service';
import { isPatchShip } from './patch-new-ships';

/** How many ship names the notice spells out before collapsing into "+N more". */
const NAME_LIMIT = 6;

/**
 * Verse News notice for new ships, in two parts:
 *
 *  1. the ships and ground vehicles the LIVE patch brought into the game data
 *     (admin feedback #510, `PatchNewShipsService`) — chips link to their Codex
 *     page; dismissed per patch;
 *  2. the Codex "Upcoming Ships" list delta (feedback d3fbc023): which ships
 *     appeared on RSI's ship matrix since the user last looked, plus favorites
 *     whose RSI production status moved (e.g. in-concept → flight-ready).
 *     A ship of part 1 is never repeated here (the matrix feed is cached for
 *     hours and still lists a hull right after the patch brought it).
 *
 * The baseline lives in `UpcomingShipsService` (localStorage, preference
 * category). A device that has never loaded the list is seeded silently, so the
 * notice only ever reports real deltas. Dismissing, or visiting the upcoming
 * list, acknowledges it. Renders nothing when there is no delta — no empty box.
 */
@Component({
  selector: 'sc-upcoming-ships-notice',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (count() > 0) {
      <section class="notice sc-card" [attr.aria-label]="titleKey() | translate">
        <div class="head">
          <span class="icon" aria-hidden="true">🚀</span>
          <h2>{{ titleKey() | translate }}</h2>
          <button type="button" class="dismiss" (click)="dismiss()"
                  [attr.aria-label]="'news.upcomingShips.dismiss' | translate"
                  [scTooltip]="'news.upcomingShips.dismiss' | translate">×</button>
        </div>

        @if (patch(); as p) {
          <p class="line">
            <strong>{{ (p.ships.length === 1 ? 'news.upcomingShips.patchOne' : 'news.upcomingShips.patchMany')
              | translate: { count: p.ships.length, patch: p.patch } }}</strong>
          </p>
          <ul class="ships">
            @for (ship of p.ships; track ship.className) {
              <li><a class="ship link" [routerLink]="['/codex/ship', ship.className]"><span class="nm">{{ ship.name }}</span></a></li>
            }
          </ul>
          @if (p.editions > 0) {
            <p class="line sub">{{ 'news.upcomingShips.patchEditions' | translate: { count: p.editions } }}</p>
          }
        }

        @if (added().length > 0) {
          <p class="line">
            <strong>{{ (added().length === 1 ? 'news.upcomingShips.addedOne' : 'news.upcomingShips.addedMany')
              | translate: { count: added().length } }}</strong>
          </p>
          <ul class="ships">
            @for (ship of addedShown(); track ship.id) {
              <li class="ship" [class.wish]="isWished(ship)">
                @if (isWished(ship)) { <svg class="sc-action-icon is-filled" viewBox="0 0 24 24" aria-hidden="true">@for (d of wishPath; track $index) { <path [attr.d]="d" /> }</svg> }
                <span class="nm">{{ ship.name }}</span>
              </li>
            }
            @if (addedRest() > 0) {
              <li class="ship more">{{ 'news.upcomingShips.more' | translate: { count: addedRest() } }}</li>
            }
          </ul>
        }

        @if (wishedUpdates().length > 0) {
          <p class="line">
            <strong>{{ 'news.upcomingShips.wishedUpdated' | translate: { count: wishedUpdates().length } }}</strong>
          </p>
          <ul class="ships">
            @for (ship of wishedUpdates(); track ship.id) {
              <li class="ship wish">
                <svg class="sc-action-icon is-filled" viewBox="0 0 24 24" aria-hidden="true">@for (d of wishPath; track $index) { <path [attr.d]="d" /> }</svg>
                <span class="nm">{{ ship.name }}</span>
                @if (ship.productionStatus) { <span class="st">{{ statusLabel(ship) | translate }}</span> }
              </li>
            }
          </ul>
        }

        <a class="cta" routerLink="/codex/upcoming">{{ 'news.upcomingShips.open' | translate }} →</a>
      </section>
    }
  `,
  styles: [`
    :host { display: block; }
    .notice { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px;
      border-left: 3px solid var(--sc-accent); }
    .head { display: flex; align-items: center; gap: 8px; }
    .head h2 { margin: 0; font-size: 0.95rem; }
    .icon { font-size: 1rem; }
    .dismiss { margin-left: auto; width: 26px; height: 26px; border: 0; border-radius: 8px;
      background: transparent; color: var(--sc-fg-2); font-size: 1.1rem; line-height: 1; cursor: pointer; }
    .dismiss:hover { color: var(--sc-fg-0); background: var(--sc-bg-2); }
    .line { margin: 0; font-size: 0.82rem; color: var(--sc-fg-1); }
    .line.sub { color: var(--sc-fg-2); }
    .ship.link { color: var(--sc-fg-0); text-decoration: none; }
    .ship.link:hover { border-color: var(--sc-accent); color: var(--sc-accent); }
    .ships { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .ship { display: inline-flex; align-items: center; gap: 5px; padding: 4px 9px; border-radius: 999px;
      border: 1px solid var(--sc-border); background: var(--sc-bg-2); font-size: max(0.75rem, var(--sc-fs-floor)); }
    .ship.wish { border-color: color-mix(in srgb, var(--sc-accent) 44%, transparent); }
    .ship .sc-action-icon { width: 14px; height: 14px; flex: none; fill: none; stroke: var(--sc-accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .ship .sc-action-icon.is-filled { fill: color-mix(in srgb, var(--sc-accent) 28%, transparent); }
    .ship .st { color: var(--sc-fg-2); font-size: max(0.68rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.04em; }
    .ship.more { color: var(--sc-fg-2); background: transparent; border-style: dashed; }
    .cta { align-self: flex-start; margin-top: 2px; color: var(--sc-accent); text-decoration: none;
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor)); letter-spacing: 0.06em; text-transform: uppercase; }
    .cta:hover { text-decoration: underline; }
  `],
})
export class UpcomingShipsNoticeComponent implements OnInit {
  private readonly svc = inject(UpcomingShipsService);
  private readonly patchSvc = inject(PatchNewShipsService);

  /** The LIVE patch's new ships and vehicles, null once dismissed for this patch. */
  readonly patch = this.patchSvc.unseen;
  /** Matrix delta minus the ships the patch itself brought (#510: no double report). */
  readonly added = computed(() => {
    const own = this.patch()?.ships ?? this.patchSvc.data()?.ships ?? [];
    const added = this.svc.diff().added ?? [];
    return own.length ? added.filter((s) => !isPatchShip(s.name, own)) : added;
  });
  readonly wishedUpdates = computed(() => this.svc.diff().wishedUpdates ?? []);
  protected readonly wishPath = PATH_ICONS.wish;
  readonly count = computed(() => (this.patch()?.ships.length ?? 0) + this.added().length + this.wishedUpdates().length);
  /** "New ships & vehicles" while the patch part shows; the upcoming list's name otherwise. */
  readonly titleKey = computed(() => (this.patch() ? 'news.upcomingShips.titlePatch' : 'news.upcomingShips.title'));

  readonly addedShown = computed(() => this.added().slice(0, NAME_LIMIT));
  readonly addedRest = computed(() => Math.max(0, this.added().length - NAME_LIMIT));

  ngOnInit(): void {
    // Silent: the notice is a side dish on the news page, never a spinner.
    if (!this.svc.feed()) void this.svc.refresh(true);
    void this.patchSvc.ensureLoaded();
  }

  isWished(ship: UpcomingShip): boolean {
    return this.svc.isWished(ship.id);
  }

  dismiss(): void {
    this.svc.acknowledge();
    this.patchSvc.acknowledge();
  }

  statusLabel(ship: UpcomingShip): string {
    const s = (ship.productionStatus ?? '').toLowerCase();
    if (s === 'in-concept' || s === 'in concept') return 'codex.upcoming.status.concept';
    if (s === 'flight-ready' || s === 'flight ready') return 'codex.upcoming.status.flightReady';
    return ship.productionStatus ?? '';
  }
}
