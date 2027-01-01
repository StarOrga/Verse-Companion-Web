import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScPopoverDismissDirective } from '../../shared/popover/sc-popover-dismiss.directive';
import type { EinsatzStep } from '../data/hq-einsatz.service';
import { HqAppLaunchComponent } from '../hq-app-launch.component';
import { HqLogDialogComponent } from '../now/hq-log-dialog.component';
import { HqMissionsPopoverComponent } from '../now/hq-missions-popover.component';
import { HqNowFriendsComponent } from '../now/hq-now-friends.component';
import { HqNowRefineryComponent } from '../now/hq-now-refinery.component';
import { HqNowComponent } from '../now/hq-now.component';
import { HqChartGameComponent } from './hq-chart-game.component';
import { placeKey } from './hq-chart-places';
import { HqChartWindowComponent } from './hq-chart-window.component';
import { HqChartService } from './hq-chart.service';
import { CHART_STYLES, HQ_SURFACE_STYLES } from './hq-chart.styles';
import { HqPlacesService } from './hq-places.service';

/** Neighbouring steps at one place, as the rail shows them. */
interface RailStop {
  readonly key: string | null;
  readonly place: string | null;
  readonly steps: readonly EinsatzStep[];
  readonly state: 'done' | 'now' | 'todo';
  /** Another Nachschub needs this place too. */
  readonly shared: { readonly nachschubId: string; readonly name: string } | null;
}

/**
 * Now in the star chart view: the camera hangs over the place the player is at, the ship's instruments lie under it, and
 * the running Einsatz is one rail of stops with the current step in the largest type on the page. A tap on a stop flies
 * there. Everything the page can do is the classic Now's ({@link HqNowComponent}); only its picture is new.
 */
@Component({
  selector: 'sc-hq-chart-now',
  standalone: true,
  imports: [
    RouterLink, TranslatePipe, ScDatePipe, ScActionDirective, ScPopoverDismissDirective, HqAppLaunchComponent, HqLogDialogComponent, HqMissionsPopoverComponent, HqNowFriendsComponent,
    HqNowRefineryComponent, HqChartGameComponent, HqChartWindowComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-hq-chart-window class="win" mode="close" />
    <section class="here" aria-labelledby="hq-now-anchor">
      @if (!live.loaded()) {
        <p class="quiet" role="status">{{ 'hq.now.loading' | translate }}</p>
      } @else if (live.error() && !live.state()) {
        <p class="err" role="alert">{{ live.error()! | translate }}</p>
        <button type="button" scAction tier="secondary" (click)="live.refresh()">{{ 'hq.now.retry' | translate }}</button>
      } @else if (!live.state()) {
        <h2 id="hq-now-anchor">{{ connectTitle() | translate }}</h2>
        <p class="quiet">{{ (appStatus() === 'ready' ? 'hq.now.connect.syncOffHint' : 'hq.now.connect.hint') | translate }}</p>
        @if (appAction(); as a) { <sc-hq-app-launch class="launch" [mode]="a" /> }
      } @else {
        <span class="state" id="hq-now-anchor" [class.live]="gameLive()"><i></i>{{ (gameLive() ? 'hq.now.anchor.label' : 'hq.now.anchor.lastSeen') | translate }}</span>
        @if (gamePlace(); as p) {
          <p class="where">{{ p.name }}</p>
          @if (p.outer) { <p class="sys">{{ p.outer }}</p> }
        } @else if (location(); as loc) {
          <p class="where">{{ placeName(loc.name) }}</p>
          @if (loc.system) { <p class="sys">{{ loc.system }}</p> }
        } @else {
          <p class="where unknown">{{ 'hq.now.anchor.unknown' | translate }}</p>
        }
        @if (ship(); as s) { <p class="quiet">{{ 'hq.now.anchor.ship' | translate }} <b>{{ s }}</b></p> }
        @if (gameLive()) {
          <p class="zones">
            <span class="sc-sr-only">{{ 'hq.now.zone.label' | translate }}</span>
            @if (zones(); as list) {
              @for (z of list; track z) { <span class="zone" [class.alert]="z === 'restricted' || z === 'commDown'">{{ 'hq.now.zone.' + z | translate }}</span> }
            } @else {
              <span class="zone dim">{{ 'hq.now.zone.unknown' | translate }}</span>
            }
            @if (fuelLow(); as f) { <span class="zone alert">{{ 'hq.now.hint.fuel.' + f.kind | translate }}</span> }
            @if (hangarQueue(); as h) { <span class="zone alert">{{ hangarHintKey(h) | translate: { position: h.position, min: hangarMinutes(h) } }}</span> }
          </p>
        }
        @if (lastSignal(); as at) { <p class="quiet small">{{ (gameLive() ? 'hq.now.fresh.updated' : 'hq.now.fresh.ended') | translate: { at: (at | scDate: 'datetime') } }}</p> }
        @if (!gameLive() && appAction(); as a) {
          <p class="off"><span class="quiet">{{ 'hq.appStatus.state.' + appStatus() | translate }}</span><sc-hq-app-launch look="pill" [mode]="a" [tipped]="true" /></p>
        }
      }
    </section>
    <span class="tools">
      <sc-hq-now-friends />
      @if (live.loaded() && live.state()) { <sc-hq-missions-popover [contracts]="contracts()" /> }
    </span>
    <sc-hq-chart-game class="dials" part="dials" [view]="game()" />

    <section class="step" [attr.aria-label]="'hq.now.path.title' | translate">
      @if (offer(); as o) {
        <div class="offer" role="status" data-event-offer>
          <span>{{ (o.arenaCommander ? 'hq.events.offer.ac' : 'hq.events.offer.area') | translate: { event: offerEventName(), name: offerName() } }}</span>
          <button type="button" scAction tier="secondary" (click)="takeOffer(o.nachschubId)">{{ 'hq.events.offer.switch' | translate }}</button>
          <button type="button" scAction tier="secondary" (click)="waveOff()">{{ 'hq.events.offer.notNow' | translate }}</button>
        </div>
      }
      <div class="run">
        @if (nachschub(); as n) {
          <b class="n-name">{{ n.name }}</b>
          @if (switchable().length > (archivedFocus() ? 0 : 1)) {
            <span class="sw" [scPopoverDismiss]="menuOpen()" (dismissed)="menuOpen.set(false)">
              <button type="button" class="turn" aria-haspopup="menu" [attr.aria-expanded]="menuOpen()" (click)="menuOpen.set(!menuOpen())">{{ 'hq.run.switch' | translate }}</button>
              @if (menuOpen()) {
                <ul class="menu" role="menu" (keydown.escape)="menuOpen.set(false)">
                  @for (m of switchable(); track m.id) {
                    <li role="none"><button type="button" role="menuitemradio" [attr.aria-checked]="m.id === n.id" (click)="choose(m.id)"><span>{{ m.name }}</span><small class="num">{{ m.done }}/{{ m.total }}</small></button></li>
                  }
                </ul>
              }
            </span>
          }
        }
        @if (bundle().length > 1) {
          <span class="etabs" role="group" [attr.aria-label]="'hq.run.einsaetze' | translate">
            @for (e of bundle(); track e.id; let i = $index) {
              <button type="button" class="turn" [attr.aria-pressed]="e.id === activeEinsatz()?.id" [class.fin]="e.status === 'done'" (click)="pickEinsatz(e.id)">E{{ i + 1 }} · {{ e.title }}</button>
            }
          </span>
        } @else if (activeEinsatz(); as e) { <span class="quiet">{{ e.title }}</span> }
        @if (total()) { <span class="quiet num count">{{ 'hq.run.stepOf' | translate: { n: shownStep(), total: total() } }}</span> }
      </div>
      @if (archivedFocus()) { <p class="quiet" role="note">{{ 'hq.run.archived' | translate }}</p> }

      @if (nextStep(); as st) {
        <div class="big">
          <div class="big-t">
            <h2>{{ st.label }}@if (st.qty !== null) { <span class="num"> ×{{ st.qty }}</span> }</h2>
            <p class="quiet">{{ 'hq.step.kind.' + st.kind | translate }}@if (st.location) { · {{ placeName(st.location) }} }</p>
          </div>
          <div class="cta">
            @if (lastDone(); as ld) { <button type="button" scAction tier="secondary" (click)="undoLast(ld.ord)">{{ 'hq.log.undo' | translate }}</button> }
            <button type="button" scAction tier="primary" (click)="finish(st.ord)">{{ 'hq.run.finish' | translate }}</button>
          </div>
        </div>
      } @else if (graphSteps().length) {
        <div class="big">
          <div class="big-t"><h2>{{ 'hq.run.allDone' | translate }}</h2><p class="quiet">{{ 'hq.run.allDoneHint' | translate }}</p></div>
          <div class="cta">
            @if (lastDone(); as ld) { <button type="button" scAction tier="secondary" (click)="undoLast(ld.ord)">{{ 'hq.log.undo' | translate }}</button> }
            <a scAction tier="secondary" [routerLink]="planen.commands" [fragment]="planen.fragment">{{ 'hq.run.toPlanen' | translate }}</a>
          </div>
        </div>
      } @else {
        <div class="big">
          <div class="big-t">
            @if (nachschub(); as n) {
              <h2>{{ 'hq.einsatz.noneYet.title' | translate: { name: n.name } }}</h2><p class="quiet">{{ 'hq.einsatz.noneYet.hint' | translate }}</p>
            } @else {
              <h2>{{ 'hq.run.emptyTitle' | translate }}</h2><p class="quiet">{{ 'hq.now.path.empty' | translate }}</p>
            }
          </div>
          <div class="cta"><a scAction tier="secondary" [routerLink]="planen.commands" [fragment]="planen.fragment">{{ 'hq.run.toPlanen' | translate }}</a></div>
        </div>
      }

      @if (rail().length) {
        <ol class="rail" [attr.aria-label]="'hq.now.path.title' | translate">
          @for (r of rail(); track $index; let i = $index) {
            <li [class]="r.state" [class.picked]="r.key && places.selected()?.key === r.key" [attr.aria-current]="r.state === 'now' ? 'step' : null">
              <button type="button" class="stop" [disabled]="!onChart(r.key)" (click)="chart.show(r.key)">
                <b class="no">@if (r.state === 'done') { <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> } @else { {{ i + 1 }} }</b>
                <span class="pl">{{ r.place ? placeName(r.place) : ('hq.chart.unplaced' | translate) }}</span>
              </button>
              @for (s of r.steps; track s.ord) { <p class="task" [class.fin]="s.state === 'done'"><span>{{ 'hq.step.kind.' + s.kind | translate }}</span> {{ s.label }}@if (s.qty !== null) { ×{{ s.qty }} }</p> }
              @if (r.shared; as sh) { <button type="button" class="turn sh" (click)="choose(sh.nachschubId)">{{ 'hq.run.sharedStop' | translate: { name: sh.name } }}</button> }
            </li>
          }
        </ol>
      }
    </section>

    <aside class="plate side">
      <div class="scroll">
        <sc-hq-chart-game part="rows" [view]="game()" [at]="live.stateUpdatedAt()" />
        <sc-hq-now-refinery [now]="clock()" />
        @if (live.loaded() && live.state()) {
          <section class="log" aria-labelledby="hq-now-log">
            <div class="log-head">
              <h3 id="hq-now-log">{{ 'hq.now.log.title' | translate }}</h3>
              @if (live.events().length > PREVIEW) { <button type="button" class="turn" (click)="logOpen.set(true)">{{ 'hq.log.showAll' | translate }}</button> }
            </div>
            @if (preview().length === 0) {
              <p class="quiet">{{ 'hq.log.empty' | translate }}</p>
            } @else {
              <ul>
                @for (ev of preview(); track ev.id; let first = $first) {
                  <li [attr.data-log-first]="first ? '' : null" [class.undone]="ev.undone">
                    <time class="num quiet" [attr.datetime]="ev.at">{{ ev.at | scDate: 'time' }}</time>
                    <span class="text">{{ label(ev).key | translate: label(ev).params }}</span>
                    @if (ev.undone) { <span class="quiet">{{ 'hq.log.undone' | translate }}</span> }
                    @else if (live.undoable(ev)) { <button type="button" class="turn" (click)="live.undo(ev.id)">{{ 'hq.log.undo' | translate }}</button> }
                  </li>
                }
              </ul>
            }
          </section>
        } @else {
          <p class="quiet">{{ 'hq.log.empty' | translate }}</p>
        }
      </div>
    </aside>

    @if (live.toast(); as t) {
      <div #toast class="toast" role="status">
        <span class="text">{{ label(t).key | translate: label(t).params }}</span>
        <button type="button" scAction tier="secondary" (click)="live.undo(t.id)">{{ 'hq.log.undo' | translate }}</button>
      </div>
    }
    @if (logOpen()) { <sc-hq-log-dialog (closed)="logOpen.set(false)" /> }
  `,
  styles: [
    HQ_SURFACE_STYLES,
    CHART_STYLES,
    `
      :host { display: grid; grid-template: minmax(0, 1fr) auto auto / minmax(0, 1fr) minmax(300px, 384px); gap: 0 var(--sc-space-6, 32px); min-height: 0; }
      .win { grid-area: 1 / 1 / 2 / 2; }
      .here { grid-area: 1 / 1 / 2 / 2; z-index: 1; align-self: start; justify-self: start; display: flex; flex-direction: column; gap: 4px; max-width: 46%; pointer-events: none; text-shadow: 0 0 12px #000; }
      .here > * { pointer-events: auto; }
      .state { display: inline-flex; align-items: center; gap: var(--sc-space-2, 8px); color: var(--sc-fg-2); font-size: 0.875rem; }
      .state i { width: 8px; height: 8px; border-radius: 50%; background: var(--sc-fg-2); }
      .state.live { color: var(--sc-fg-1); }
      .state.live i { background: var(--sc-success); box-shadow: 0 0 8px var(--sc-success); }
      .where { color: var(--sc-fg-0); font: 600 clamp(1.75rem, 3.4vw, 2.75rem) / 1.05 var(--sc-font-display); letter-spacing: 0.01em; overflow-wrap: anywhere; }
      .where.unknown { color: var(--sc-fg-2); font-size: 1.5rem; }
      .sys { color: var(--sc-fg-1); font-size: 1rem; }
      .small { font-size: 0.8125rem; }
      .quiet b { color: var(--sc-fg-0); font-weight: 600; }
      .zones { display: flex; flex-wrap: wrap; gap: 4px; }
      .zone { padding: 2px 10px; border-radius: 999px; background: color-mix(in srgb, var(--sc-accent) 16%, rgb(0 0 0 / 0.5)); color: var(--sc-fg-0); font-size: 0.8125rem; text-shadow: none; }
      .zone.alert { background: color-mix(in srgb, var(--sc-warning) 22%, rgb(0 0 0 / 0.5)); color: var(--sc-warning); }
      .zone.dim { color: var(--sc-fg-2); }
      .off { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-3, 12px); }
      .tools { grid-area: 1 / 1 / 2 / 2; z-index: 2; align-self: start; justify-self: end; display: inline-flex; gap: var(--sc-space-3, 12px); }
      .dials { display: block; grid-area: 2 / 1 / 3 / 2; z-index: 1; padding: 0 0 var(--sc-space-5, 24px); }
      .step { grid-area: 3 / 1 / 4 / 2; z-index: 1; display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); min-width: 0; }
      .offer { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border-radius: 8px; background: color-mix(in srgb, var(--sc-accent) 14%, var(--surface-canvas)); }
      .offer span { flex: 1 1 12rem; }
      .run { display: flex; flex-wrap: wrap; align-items: center; gap: 4px var(--sc-space-3, 12px); min-height: 32px; font-size: 0.875rem; }
      .n-name { color: var(--sc-accent); font: 600 0.9375rem / 1.2 var(--sc-font-display); letter-spacing: 0.04em; }
      .count { margin-left: auto; }
      .turn { min-height: 32px; max-width: 100%; padding: 0 10px; border: 1px solid color-mix(in srgb, var(--sc-accent) 25%, transparent); border-radius: 999px; background: none; color: var(--sc-fg-1); font: 400 0.8125rem / 1.2 var(--sc-font-body); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
      .turn:hover { border-color: var(--sc-accent); color: var(--sc-fg-0); }
      .turn[aria-pressed='true'] { background: color-mix(in srgb, var(--sc-accent) 20%, transparent); color: var(--sc-fg-0); }
      .turn.fin { text-decoration: line-through; }
      .turn:focus-visible, .stop:focus-visible, .menu button:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
      .etabs { display: inline-flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
      .sw { position: relative; }
      .menu { position: absolute; z-index: 20; bottom: calc(100% + 6px); left: 0; min-width: 240px; padding: 6px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); box-shadow: 0 12px 32px rgb(0 0 0 / 0.6); }
      .menu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 40px; padding: 0 10px; border: 0; border-radius: 4px; background: none; color: var(--sc-fg-0); font: inherit; text-align: start; cursor: pointer; }
      .menu button:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
      .menu button[aria-checked='true'] { color: var(--sc-accent); }
      .big { display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-5, 24px); }
      .big-t { min-width: 0; }
      .big h2 { font-size: 1.625rem; text-shadow: 0 0 16px #000; }
      .big h2 .num { color: var(--sc-accent); }
      .cta { flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--sc-space-2, 8px); }
      /* ds-new: rail of stops: the route of the chart as one row, the current stop lit. */
      .rail { display: flex; gap: var(--sc-space-5, 24px); margin-top: var(--sc-space-1, 4px); padding: 2px 2px 4px; overflow-x: auto; scrollbar-width: thin; }
      .rail li { position: relative; flex: 0 0 auto; width: 176px; display: flex; flex-direction: column; gap: 2px; font-size: 0.875rem; }
      .rail li:not(:last-child)::after { content: ''; position: absolute; top: 15px; left: calc(100% - 4px); width: 24px; height: 1px; background: color-mix(in srgb, var(--sc-accent) 60%, transparent); }
      .stop { display: flex; align-items: center; gap: var(--sc-space-2, 8px); min-height: 32px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sc-fg-1); font: 600 0.9375rem / 1.2 var(--sc-font-body); text-align: left; cursor: pointer; }
      .stop:disabled { cursor: default; }
      .stop:not(:disabled):hover .pl, .picked .pl { color: var(--sc-accent); }
      .no { flex: none; display: grid; place-items: center; width: 24px; height: 24px; box-sizing: border-box; border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, transparent); border-radius: 50%; color: var(--sc-accent); font: 700 0.8125rem / 1 var(--sc-font-display); }
      .now .no { border-color: transparent; background: var(--sc-accent); color: var(--surface-canvas); box-shadow: 0 0 14px color-mix(in srgb, var(--sc-accent) 60%, transparent); }
      .now .pl { color: var(--sc-fg-0); }
      .done { opacity: 0.6; }
      .done .no svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.5; }
      .task { padding-left: 32px; color: var(--sc-fg-1); line-height: 1.35; overflow-wrap: anywhere; }
      .task span { color: var(--sc-fg-2); }
      .task.fin { text-decoration: line-through; text-decoration-color: var(--sc-fg-2); }
      .sh { align-self: flex-start; white-space: normal; border-radius: 8px; text-align: left; padding: 4px 8px; }
      .side { grid-area: 1 / 2 / 4 / 3; min-height: 0; display: flex; }
      .side > .scroll { flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--sc-space-5, 24px); min-width: 0; padding: var(--sc-space-4, 16px); }
      .log-head { display: flex; align-items: center; justify-content: space-between; min-height: 32px; }
      .log li { display: flex; align-items: center; gap: var(--sc-space-3, 12px); min-height: 36px; border-top: 1px solid color-mix(in srgb, var(--sc-accent) 9%, transparent); font-size: 0.875rem; }
      .log li:first-child { border-top: 0; }
      .log .turn { flex: none; }
      .undone .text { color: var(--sc-fg-2); text-decoration: line-through; }
      .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .toast { position: fixed; z-index: 50; left: var(--sc-mid, 50%); bottom: var(--sc-lane-transient-bottom, 16px); transform: translateX(-50%); display: flex; align-items: center; gap: var(--sc-space-3, 12px); max-width: min(480px, calc(100vw - 24px)); padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); box-shadow: 0 8px 28px rgb(0 0 0 / 0.55); }
      /* A low window: place and instruments share the height, nothing stands on the dials. */
      @media (min-width: 1024px) and (max-height: 819px) { .here { gap: 2px; } .where { font-size: 1.75rem; } .zone { padding: 0 8px; } .dials { padding-bottom: 8px; } .step { gap: 4px; } .big h2 { font-size: 1.25rem; } .task { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; } }
      @media (max-width: 1023px) {
        :host { grid-template: minmax(300px, 44svh) auto auto auto / minmax(0, 1fr); gap: var(--sc-space-4, 16px) 0; }
        .win { margin-inline: calc(-1 * var(--sc-page-gutter, 16px)); }
        .here { max-width: 62%; }
        .dials { padding: 0; }
        .side { grid-area: 4 / 1 / 5 / 2; }
        .side > .scroll { overflow: visible; }
        .turn { min-height: 44px; }
        .stop { min-height: 44px; }
        .rail li:not(:last-child)::after { top: 21px; }
      }
      @media (max-width: 720px) {
        .big { flex-direction: column; align-items: stretch; gap: var(--sc-space-3, 12px); }
        .big h2 { font-size: 1.375rem; }
        .cta { flex-wrap: nowrap; flex-direction: row-reverse; }
        .cta > * { flex: 1 1 auto; justify-content: center; min-height: 48px; }
        .count { margin-left: 0; }
        .rail { margin-inline: calc(-1 * var(--sc-page-gutter, 16px)); padding-inline: var(--sc-page-gutter, 16px); }
        .toast { left: var(--sc-fab-clear-inline, 12px); right: var(--sc-fab-clear-inline, 12px); transform: none; max-width: none; }
      }
    `,
  ],
})
export class HqChartNowComponent extends HqNowComponent {
  protected readonly chart = inject(HqChartService);
  protected readonly places = inject(HqPlacesService);

  /** A stop the chart has a place for; what is done already is not a place of the open route any more. */
  protected onChart(key: string | null): boolean {
    return !!key && this.places.byKey().has(key);
  }

  /** The whole Einsatz, neighbouring steps at one place joined; done stops stay on the rail. */
  protected readonly rail = computed<RailStop[]>(() => {
    const next = this.nextStep()?.ord ?? null;
    const out: { key: string | null; place: string | null; steps: EinsatzStep[] }[] = [];
    for (const s of this.run.steps()) {
      const key = s.location ? placeKey(s.location) : null;
      const last = out.at(-1);
      if (last && last.key === key) last.steps.push(s);
      else out.push({ key, place: s.location, steps: [s] });
    }
    return out.map((r) => ({
      ...r,
      state: r.steps.every((s) => s.state === 'done') ? 'done' : r.steps.some((s) => s.ord === next) ? 'now' : 'todo',
      shared: this.sharedStops().find((x) => x.location.toLowerCase() === r.place?.toLowerCase()) ?? null,
    }));
  });
}
