import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { hqMining, hqMiningNew, hqMiningOrder } from '../hq-routes';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { MiningKindIconComponent, MiningNumberPipe, MiningStatusComponent } from '../mining/mining.ui';
import { openOrders, orderFigure } from './hq-crew-orders.util';

/** How many open orders stand on Planen; the rest is one click away on the list. */
export const PLAN_ORDERS_MAX = 4;
/** The refinery countdown on the cards: the order page's cadence. */
const TICK_MS = 15_000;

/**
 * HQ Planen: the card group "Crew-Auftraege" (concept round 7, r7-d-place: rail Planen -> the order's card -> the order).
 * The open orders of the reader as anchor cards (kind, name, status, the one number of that status, crew size), a link
 * to the whole list and one secondary way to start a new order (the page's primary stays the Nachschub one).
 * Orders friends shared with the reader stay on the list page: they are someone else's run, read-only, and a second
 * load with its own error state would crowd this one-screen planning page.
 * A failed load is one quiet line with a retry: the HQ page never breaks because of this block.
 */
@Component({
  selector: 'sc-hq-plan-orders',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, MiningKindIconComponent, MiningStatusComponent, MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (signedIn()) {
      <section class="orders" aria-labelledby="hq-plan-orders-h" [attr.data-orders]="svc.state()">
        <div class="head">
          <h3 id="hq-plan-orders-h" class="h">{{ 'mining.list.title' | translate }}
            @if (svc.state() === 'ready' && open().length) { <small>{{ open().length }}</small> }
          </h3>
          <a class="all" [routerLink]="listLink" data-link="list">{{ 'mining.hq.all' | translate }}</a>
          <a scAction tier="secondary" [routerLink]="newLink" data-link="new">{{ 'mining.list.new' | translate }}</a>
        </div>
        @switch (svc.state()) {
          @case ('error') {
            <p class="quiet" role="status" data-state="error">
              {{ 'mining.hq.loadError' | translate }}
              <button type="button" scAction tier="secondary" (click)="svc.load()">{{ 'errors.retry' | translate }}</button>
            </p>
          }
          @case ('ready') {
            @if (open().length === 0) {
              <p class="quiet" data-state="empty"><b>{{ 'mining.hq.empty' | translate }}</b> {{ 'mining.hq.emptyBody' | translate }}</p>
            } @else {
              <ul class="cards" [attr.aria-label]="'mining.hq.aria' | translate">
                @for (o of shown(); track o.id) {
                  @let f = figure(o);
                  <li>
                    <a class="card" [routerLink]="orderLink(o.id)" [attr.data-order]="o.id">
                      <sc-mining-kind-icon [kind]="o.kind" />
                      <span class="main">
                        <span class="name">{{ o.name }}</span>
                        <span class="meta">{{ 'mining.list.crewCount' | translate: { n: o.crew.length } }}</span>
                      </span>
                      <span class="side">
                        <sc-mining-status [status]="o.status" />
                        <span class="fig" [attr.data-figure]="f.kind">
                          @switch (f.kind) {
                            @case ('left') { {{ 'mining.timer.left' | translate: { h: f.h, m: f.m } }} }
                            @case ('ready') { {{ 'mining.timer.done' | translate }} }
                            @case ('value') { {{ 'mining.hq.figure.value' | translate: { amount: (f.amount | mpNum) } }} }
                            @case ('owed') { {{ 'mining.hq.figure.owed' | translate: { amount: (f.amount | mpNum) } }} }
                          }
                        </span>
                      </span>
                    </a>
                  </li>
                }
              </ul>
              @if (open().length > shown().length) {
                <a class="more" [routerLink]="listLink">{{ 'mining.hq.more' | translate: { n: open().length - shown().length } }}</a>
              }
            }
          }
          @default {
            <p class="quiet" role="status" aria-busy="true" data-state="loading">{{ 'mining.list.loading' | translate }}</p>
          }
        }
      </section>
    }
  `,
  styles: [
    `
      :host { display: block; flex: none; min-width: 0; }
      .orders { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); }
      .head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); }
      .h { margin: 0; margin-right: auto; font: 600 1rem var(--sc-font-display, inherit); color: var(--sc-fg-0); }
      .h small { margin-left: var(--sc-space-1, 4px); color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .all, .more { color: var(--sc-accent); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .more { align-self: flex-start; }
      .quiet { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .quiet b { color: var(--sc-fg-1); font-weight: 600; }
      .cards { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sc-space-2, 8px); grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr)); }
      /* Two rows: name with its status, then crew size with the figure. The name shares its row with the short
         status pill only, so a long figure never squeezes it into three lines. */
      .card { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: 'icon name status' 'icon meta fig';
        align-items: center; gap: var(--sc-space-1, 4px) var(--sc-space-3, 12px); height: 100%; box-sizing: border-box;
        padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); color: inherit; text-decoration: none; transition: border-color 160ms ease; }
      .card:hover { border-color: var(--sc-accent); }
      .card:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
      .card sc-mining-kind-icon { grid-area: icon; }
      .main, .side { display: contents; }
      .name { grid-area: name; min-width: 0; color: var(--sc-fg-0); font-weight: 600; overflow-wrap: anywhere; }
      .meta { grid-area: meta; min-width: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .card sc-mining-status { grid-area: status; justify-self: end; }
      .fig { grid-area: fig; justify-self: end; text-align: right; color: var(--sc-fg-1); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }
      .fig[data-figure='ready'] { color: var(--sc-warning); }
      /* Desktop: title, cards and links share one line, the plan below gets the height. */
      @media (min-width: 1024px) {
        .orders { flex-direction: row; align-items: center; gap: var(--sc-space-4, 16px); }
        .head { display: contents; }
        .h { margin: 0; }
        .cards, .quiet { flex: 1; order: 1; }
        .cards { grid-template-columns: repeat(auto-fit, minmax(16rem, 26rem)); }
        .all, .more, .head [scAction] { order: 2; white-space: nowrap; }
      }
      /* Phones: name, then crew size, then status and figure side by side, all free to wrap. */
      @media (max-width: 560px) {
        .card { grid-template-columns: auto auto minmax(0, 1fr); grid-template-areas: 'icon name name' 'icon meta meta' 'icon status fig'; }
        .card sc-mining-status { justify-self: start; }
        .fig { justify-self: start; text-align: left; }
      }
      /* Phones: title and action share the row, the way to the list stands under them. */
      @media (max-width: 720px) { .all { order: 1; flex-basis: 100%; display: flex; align-items: center; min-height: 48px; } }
    `,
  ],
})
export class HqPlanOrdersComponent {
  protected readonly svc = inject(WorkOrdersService);
  private readonly auth = inject(AuthService);
  protected readonly signedIn = computed(() => !!this.auth.user());
  protected readonly listLink = hqMining;
  protected readonly newLink = hqMiningNew;
  protected readonly orderLink = hqMiningOrder;

  private readonly now = signal(Date.now());
  protected readonly open = computed(() => openOrders(this.svc.orders()));
  protected readonly shown = computed(() => this.open().slice(0, PLAN_ORDERS_MAX));

  constructor() {
    // Each visit reads the current state (another device may have changed an order), like the list page.
    if (this.auth.user() && this.svc.state() !== 'loading') void this.svc.load();
    // Outside the zone: a page with this block still becomes stable (tests, hydration); the signal re-renders the cards.
    const t = inject(NgZone).runOutsideAngular(() => setInterval(() => this.now.set(Date.now()), TICK_MS));
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  protected figure(o: Parameters<typeof orderFigure>[0]) {
    return orderFigure(o, this.now());
  }
}
