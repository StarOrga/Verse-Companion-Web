import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild, input } from '@angular/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { TranslatePipe } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScPopoverDismissDirective } from '../../shared/popover/sc-popover-dismiss.directive';
import { ScStepComponent } from '../../shared/step/sc-step.component';
import { type Einsatz, type EinsatzStep, HqEinsatzService } from '../data/hq-einsatz.service';
import { hqPage } from '../hq-routes';
import { NachschubFocusService } from '../nachschub/nachschub-focus.service';
import { NachschubService } from '../nachschub/nachschub.service';
import { gatherStopIndex } from '../nachschub/nachschub-target.util';
import { HqSuppliesService } from '../hq-supplies.service';
import { NACHSCHUB_ICON_PATHS } from '../nachschub/step-icons';
import { routeFilterKey } from '../plan/route/route-filter.store';
import { HqRouteGraphicComponent, type RouteSharedStop } from '../plan/route/route-graphic.component';
import type { RouteGraphStep } from '../plan/route/route-layout';
import { HqAppConnectionService } from './hq-app-connection.service';
import { hqAppAction } from './hq-app-status.util';
import { HqAppLaunchComponent } from '../hq-app-launch.component';
import { HqLogDialogComponent } from './hq-log-dialog.component';
import { HqNowFriendsComponent } from './hq-now-friends.component';
import { HqLiveService } from './hq-live.service';
import {
  eventLabel,
  formatLocationName,
  isGameLive,
  presenceAt,
  readContracts,
  readFuelLow,
  readHangarQueue,
  readLocation,
  readShip,
  readZones,
  type HangarQueueHint,
} from './hq-live.util';
import { HQ_NOW_PATH, currentEinsatz } from './hq-now-path';
import { EventHqService } from '../events/event-hq.service';
import { HqMissionsPopoverComponent } from './hq-missions-popover.component';
import { HqNowRefineryComponent } from './hq-now-refinery.component';
import { HqNowGameComponent } from './hq-now-game.component';
import { readGame, zonesWithGame } from './hq-live-game.util';
import { placeInfo } from '../stock/hq-stock-places';
import { HQ_PLATE_STYLES } from '../ui/hq-material';
import { mediaSignal } from '../ui/media-signal';
import { HqWorldComponent } from '../world/hq-world.component';
import { worldOf } from '../world/hq-world.model';

export const TOAST_MS = 6000;
const PREVIEW = 3;
/** The page clock: presence, fuel / hangar hints and the refinery timers (the order page's 15 s cadence). */
const PRESENCE_TICK_MS = 15_000;
/** Steps shown after the next one. */
const UPCOMING = 4;

/**
 * HQ page "Jetzt": where you are (location anchor), what is next (main path), active missions
 * (icon top right), the last events (log preview) and a toast for an auto-applied event that
 * flies into the log when it closes.
 */
@Component({
  selector: 'sc-hq-now',
  standalone: true,
  imports: [
    ScPopoverDismissDirective,
    TranslatePipe,
    ScDatePipe,
    RouterLink,
    ScActionDirective,
    ScStepComponent,
    HqMissionsPopoverComponent,
    HqLogDialogComponent,
    HqAppLaunchComponent,
    HqNowFriendsComponent,
    HqRouteGraphicComponent,
    HqNowRefineryComponent,
    HqNowGameComponent,
    HqWorldComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="phead">
      @if (!headless()) { <h2 class="page-title" id="hq-now-title">{{ 'hq.pages.jetzt' | translate }}</h2> }
      @if (nachschub(); as n) {
        <div class="run" role="group" [attr.aria-label]="'hq.run.aria' | translate">
          <span class="run-ic"><svg viewBox="0 0 24 24" aria-hidden="true">@for (p of tray; track p) { <path [attr.d]="p" /> }</svg></span>
          <span class="run-t"><small>{{ 'hq.run.for' | translate }}</small><b>{{ n.name }}</b></span>
          @if (activeEinsatz(); as e) {
            <span class="run-e">E{{ activeIndex() + 1 }} · {{ e.title }} · {{ 'hq.run.stepOf' | translate: { n: shownStep(), total: total() } }}</span>
          }
          @if (archivedFocus()) { <span class="run-a" role="note">{{ 'hq.run.archived' | translate }}</span> }
          @if (switchable().length > (archivedFocus() ? 0 : 1)) {
            <span class="sw" [scPopoverDismiss]="menuOpen()" (dismissed)="menuOpen.set(false)">
              <button type="button" scAction tier="secondary" aria-haspopup="menu" [attr.aria-expanded]="menuOpen()" (click)="menuOpen.set(!menuOpen())">{{ 'hq.run.switch' | translate }}</button>
              @if (menuOpen()) {
                <ul class="menu" role="menu" (keydown.escape)="menuOpen.set(false)">
                  @for (m of switchable(); track m.id) {
                    <li role="none">
                      <button type="button" role="menuitemradio" [attr.aria-checked]="m.id === n.id" (click)="choose(m.id)">
                        <span class="mn">{{ m.name }}</span><small>{{ m.done }}/{{ m.total }}</small>
                      </button>
                    </li>
                  }
                </ul>
              }
            </span>
          }
        </div>
      }
      <span class="phead-r">
        <sc-hq-now-friends />
        @if (live.loaded() && live.state()) { <sc-hq-missions-popover [contracts]="contracts()" /> }
      </span>
    </header>

    @if (!live.loaded()) {
      <p class="muted" role="status">{{ 'hq.now.loading' | translate }}</p>
    } @else if (live.error() && !live.state()) {
      <p class="err" role="alert">{{ live.error()! | translate }}
        <button type="button" scAction tier="secondary" (click)="live.refresh()">{{ 'hq.now.retry' | translate }}</button>
      </p>
    }

    @if (offer(); as o) {
      <div class="offer" role="status" data-event-offer>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2 6.2 6.2 2.8-6.2 2.8L12 21l-2-6.2L3.8 12 10 9.2z" /></svg>
        <span class="o-t">{{ (o.arenaCommander ? 'hq.events.offer.ac' : 'hq.events.offer.area') | translate: { event: offerEventName(), name: offerName() } }}</span>
        <button type="button" scAction tier="secondary" (click)="takeOffer(o.nachschubId)">{{ 'hq.events.offer.switch' | translate }}</button>
        <button type="button" scAction tier="secondary" (click)="waveOff()">{{ 'hq.events.offer.notNow' | translate }}</button>
      </div>
    }
    <div class="now">
      <!-- The stage: the planet you are at, what the game says about it, and the ship's instruments. Under it the route. -->
      <div class="deck">
        <section class="plate stage" [class.tall]="!graphSteps().length">
          <div class="sky" aria-hidden="true">
            <sc-hq-world [world]="world()" [place]="worldPlace()" [live]="gameLive()" [disc]="narrow() ? discPhone : graphSteps().length ? disc : discTall" />
          </div>
        @if (live.loaded() && !live.state() && !live.error()) {
          <section class="connect">
            <!-- The same state words and action as the Next-step card on Start (HqAppConnectionService). -->
            <span class="connect-title">{{ connectTitle() | translate }}</span>
            <span class="muted">{{ (appStatus() === 'ready' ? 'hq.now.connect.syncOffHint' : 'hq.now.connect.hint') | translate }}</span>
            @if (appAction(); as a) {
              <sc-hq-app-launch class="connect-go" [mode]="a" />
            }
          </section>
        }

        @if (live.loaded() && live.state()) {
          <section class="anchor" aria-labelledby="hq-now-anchor">
            <span class="eyebrow" id="hq-now-anchor">{{ (gameLive() ? 'hq.now.anchor.label' : 'hq.now.anchor.lastSeen') | translate }}</span>
            @if (gamePlace(); as p) {
              <p class="where">
                @if (p.outer) { <span class="sys">{{ p.outer }}</span><span class="sep" aria-hidden="true"> › </span> }
                <span class="place">{{ p.name }}</span>
              </p>
            } @else if (location(); as loc) {
              <p class="where">
                @if (loc.system) { <span class="sys">{{ loc.system }}</span><span class="sep" aria-hidden="true"> › </span> }
                <span class="place">{{ placeName(loc.name) }}</span>
              </p>
            } @else {
              <p class="where unknown">{{ 'hq.now.anchor.unknown' | translate }}</p>
            }
            <div class="facts">
            @if (ship(); as s) {
              <p class="ship">{{ 'hq.now.anchor.ship' | translate }} <b class="ship-name">{{ s }}</b></p>
            }
            @if (gameLive()) {
              <p class="zones">
                <span class="zones-label">{{ 'hq.now.zone.label' | translate }}</span>
                @if (zones(); as list) {
                  @for (z of list; track z) {
                    <span class="zone" [class.warn]="z === 'restricted' || z === 'commDown'">{{ 'hq.now.zone.' + z | translate }}</span>
                  }
                } @else {
                  <span class="zone unknown">{{ 'hq.now.zone.unknown' | translate }}</span>
                }
                @if (fuelLow(); as f) {
                  <span class="zone warn hint-fuel">{{ 'hq.now.hint.fuel.' + f.kind | translate }}</span>
                }
                @if (hangarQueue(); as h) {
                  <span class="zone warn hint-hangar">{{ hangarHintKey(h) | translate: { position: h.position, min: hangarMinutes(h) } }}</span>
                }
              </p>
            }
            </div>
            @if (lastSignal(); as at) {
              <p class="fresh">{{ (gameLive() ? 'hq.now.fresh.updated' : 'hq.now.fresh.ended') | translate: { at: (at | scDate: 'datetime') } }}</p>
            }
            <!-- The floating app pill left the HQ pages (HQ redesign round 4): its state and its action live here. -->
            @if (!gameLive() && appAction(); as a) {
              <p class="app-off">
                <span class="muted">{{ 'hq.appStatus.state.' + appStatus() | translate }}</span>
                <sc-hq-app-launch look="pill" [mode]="a" [tipped]="true" />
              </p>
            }
          </section>
        }

          <sc-hq-now-game class="dials" part="dials" [view]="game()" />
        </section>
        @if (graphSteps().length) {
          <section class="plate mapcol" [attr.aria-label]="'hq.panel.route' | translate">
            <sc-hq-route-graphic class="map" [steps]="graphSteps()" [current]="nextStep()?.ord ?? null" [filterKey]="filterKey()"
                                 [openLabel]="'hq.route.open' | translate" [shared]="sharedStops()" (sharedPick)="choose($event.nachschubId)" />
          </section>
        }
      </div>

      <section class="plate stepcol" [attr.aria-label]="'hq.now.path.title' | translate">
        @if (nextStep(); as st) {
          <p class="kicker">{{ 'hq.run.stepOf' | translate: { n: shownStep(), total: total() } }}@if (st.location) { · {{ st.location }} }</p>
          <h3 class="now-h">{{ 'hq.step.kind.' + st.kind | translate }}: {{ st.label }}@if (st.qty !== null) { <b class="mono"> ×{{ st.qty }}</b> }</h3>
          <div class="cta">
            <button type="button" scAction tier="primary" (click)="finish(st.ord)">{{ 'hq.run.finish' | translate }}</button>
            @if (lastDone(); as ld) {
              <button type="button" scAction tier="secondary" (click)="undoLast(ld.ord)">{{ 'hq.log.undo' | translate }}</button>
            }
          </div>
          @if (otherNachschubAt(st.location); as other) {
            <p class="shared">
              <svg viewBox="0 0 24 24" aria-hidden="true">@for (p of tray; track p) { <path [attr.d]="p" /> }</svg>
              {{ 'hq.run.sharedStop' | translate: { name: other } }}
            </p>
          }
          <div class="trail" role="list" [attr.aria-label]="'hq.now.path.title' | translate">
            @for (s of upcoming(); track s.ord) {
              <sc-step [kind]="s.kind" [label]="s.label" [qty]="s.qty" [location]="s.location" />
            }
          </div>
        } @else if (graphSteps().length) {
          <p class="kicker">{{ 'hq.run.doneKicker' | translate }}</p>
          <h3 class="now-h">{{ 'hq.run.allDone' | translate }}</h3>
          <p class="muted">{{ 'hq.run.allDoneHint' | translate }}</p>
          <a scAction tier="secondary" [routerLink]="planen.commands" [fragment]="planen.fragment">{{ 'hq.run.toPlanen' | translate }}</a>
        } @else {
          <div class="empty">
            @if (nachschub(); as n) {
              <p class="e-title">{{ 'hq.einsatz.noneYet.title' | translate: { name: n.name } }}</p>
              <p class="muted">{{ 'hq.einsatz.noneYet.hint' | translate }}</p>
            } @else {
              <p class="e-title">{{ 'hq.run.emptyTitle' | translate }}</p>
              <p class="muted">{{ 'hq.now.path.empty' | translate }}</p>
            }
            <a scAction tier="secondary" [routerLink]="planen.commands" [fragment]="planen.fragment">{{ 'hq.run.toPlanen' | translate }}</a>
          </div>
        }

        @if (bundle().length > 1) {
          <div class="etabs" role="group" [attr.aria-label]="'hq.run.einsaetze' | translate">
            @for (e of bundle(); track e.id; let i = $index) {
              <button type="button" class="etab" [attr.aria-pressed]="e.id === activeEinsatz()?.id" [class.fin]="e.status === 'done'" (click)="pickEinsatz(e.id)">
                <b>E{{ i + 1 }}</b><span>{{ e.title }}</span>
              </button>
            }
          </div>
        }

        <sc-hq-now-game class="rows" part="rows" [view]="game()" [at]="lastSignal()" />

        <!-- Crew-Auftraege: the running refinery timers, next to the log where the game's refinery event shows. -->
        <sc-hq-now-refinery [now]="clock()" />

        @if (live.loaded() && live.state()) {
          <div class="log" aria-labelledby="hq-now-log">
            <div class="log-head">
              <h3 id="hq-now-log" class="h">{{ 'hq.now.log.title' | translate }}</h3>
              @if (live.events().length > PREVIEW) {
                <button type="button" scAction tier="secondary" (click)="logOpen.set(true)">{{ 'hq.log.showAll' | translate }}</button>
              }
            </div>
            @if (preview().length === 0) {
              <p class="muted">{{ 'hq.log.empty' | translate }}</p>
            } @else {
              <ul>
                @for (ev of preview(); track ev.id; let first = $first) {
                  <li [attr.data-log-first]="first ? '' : null" [class.undone]="ev.undone">
                    <time class="mono muted" [attr.datetime]="ev.at">{{ ev.at | scDate: 'time' }}</time>
                    <span class="text">{{ label(ev).key | translate: label(ev).params }}</span>
                    @if (ev.undone) {
                      <span class="muted">{{ 'hq.log.undone' | translate }}</span>
                    } @else if (live.undoable(ev)) {
                      <button type="button" scAction tier="secondary" (click)="live.undo(ev.id)">{{ 'hq.log.undo' | translate }}</button>
                    }
                  </li>
                }
              </ul>
            }
          </div>
        }
      </section>
    </div>

    @if (live.toast(); as t) {
      <div #toast class="toast" role="status">
        <span class="text">{{ label(t).key | translate: label(t).params }}</span>
        <button type="button" scAction tier="secondary" (click)="live.undo(t.id)">{{ 'hq.log.undo' | translate }}</button>
      </div>
    }

    @if (logOpen()) {
      <sc-hq-log-dialog (closed)="logOpen.set(false)" />
    }
  `,
  styles: [
    HQ_PLATE_STYLES,
    `
      :host { display: flex; flex-direction: column; gap: var(--sc-space-3, 12px); height: var(--hq-page-h, auto); min-height: 0; }
      .offer { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-accent); border-radius: 8px; background: color-mix(in srgb, var(--sc-accent) 10%, var(--sc-bg-1)); }
      .offer svg { width: 20px; height: 20px; fill: none; stroke: var(--sc-accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
      .o-t { flex: 1; min-width: 12rem; }
      .phead { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-3, 12px); flex: none; min-height: var(--hq-head-h, 48px); }
      .page-title { margin: 0; font: 600 1.6rem / 1.2 var(--sc-font-display); }
      .phead-r { display: inline-flex; align-items: center; gap: var(--sc-space-3, 12px); margin-left: auto; }
      .muted { color: var(--sc-fg-2); margin: 0; }
      .err { color: var(--sc-danger); margin: 0; display: flex; align-items: center; gap: var(--sc-space-3, 12px); }
      .run { position: relative; display: flex; align-items: center; gap: var(--sc-space-3, 12px); padding: 4px var(--sc-space-3, 12px) 4px 6px; border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); border-radius: 8px; background: color-mix(in srgb, var(--sc-accent) 7%, var(--sc-bg-0)); min-width: 0; }
      .run-ic { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; background: color-mix(in srgb, var(--sc-accent) 16%, transparent); color: var(--sc-accent); }
      .run-ic svg, .shared svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .run-t { display: grid; line-height: 1.15; min-width: 0; }
      .run-t small { color: var(--sc-fg-2); font-size: 0.8125rem; letter-spacing: 0.08em; text-transform: uppercase; }
      .run-t b { font: 700 0.95rem var(--sc-font-display, inherit); overflow-wrap: anywhere; }
      .run-e { color: var(--sc-fg-1); font-size: 0.82rem; }
      .run-a { color: var(--sc-fg-2); font-size: 0.8125rem; max-width: 44ch; }
      .sw { position: relative; }
      .menu { position: absolute; z-index: 20; top: calc(100% + 6px); right: 0; min-width: 240px; margin: 0; padding: 6px; list-style: none; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); box-shadow: 0 12px 32px rgb(0 0 0 / 0.5); }
      .menu li { display: block; padding: 0; border: 0; }
      .menu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 36px; padding: 0 10px; border: 0; border-radius: 4px; background: transparent; color: var(--sc-fg-0); font: inherit; text-align: start; cursor: pointer; }
      .menu button:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
      .menu button[aria-checked='true'] { color: var(--sc-accent); }
      .menu button:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
      .now { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, 420px); gap: var(--sc-space-3, 12px); }
      .deck { display: flex; flex-direction: column; gap: var(--sc-space-3, 12px); min-width: 0; min-height: 0; }
      /* ds-new: the stage of Now: planet, place and instruments on one plate, no card in the card. */
      .stage { flex: none; display: flex; flex-direction: column; justify-content: flex-end; gap: var(--sc-space-4, 16px); min-height: 224px; padding: var(--sc-space-4, 16px) var(--sc-space-5, 24px); overflow: hidden; isolation: isolate; }
      .stage.tall { flex: 1; }
      .sky { position: absolute; inset: 0; z-index: -1; }
      .sky::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, var(--_deep) 22%, transparent 62%), linear-gradient(0deg, var(--_deep), transparent 55%); opacity: 0.82; }
      .mapcol { flex: 1; display: flex; flex-direction: column; min-height: 0; padding: var(--sc-space-2, 8px); }
      .map { flex: 1; min-height: 0; }
      .empty { display: grid; justify-items: start; gap: var(--sc-space-2, 8px); }
      .e-title { margin: 0; font-weight: 600; }
      .stepcol { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); padding: var(--sc-space-3, 12px) var(--sc-space-4, 16px); overflow-y: auto; }
      .kicker { margin: 0; font: 600 0.8125rem var(--sc-font-display, inherit); letter-spacing: 0.14em; text-transform: uppercase; color: var(--sc-accent); }
      .now-h { margin: 0; color: var(--sc-fg-0); font: 600 1.35rem / 1.25 var(--sc-font-display, inherit); overflow-wrap: anywhere; }
      .cta { display: flex; flex-wrap: wrap; gap: var(--sc-space-2, 8px); }
      .shared { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--sc-fg-2); font-size: 0.82rem; }
      .shared svg { width: 16px; height: 16px; color: var(--sc-accent); }
      .trail { opacity: 0.8; padding-left: var(--sc-space-3, 12px); border-left: 2px dashed var(--sc-border); }
      .etabs { display: flex; flex-wrap: wrap; gap: 6px; }
      .etab { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 32px; padding: 0 10px; border: 1px solid var(--sc-border); border-radius: 999px; background: transparent; color: var(--sc-fg-2); font: inherit; font-size: 0.8125rem; cursor: pointer; }
      .etab b { color: var(--sc-accent); font-family: var(--sc-font-display, inherit); }
      .etab span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 14ch; }
      .etab[aria-pressed='true'] { color: var(--sc-fg-0); border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 16%, transparent); }
      .etab.fin { text-decoration: line-through; }
      .etab:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .anchor { margin-block: auto 0; max-width: 68%; }
      .eyebrow { font-size: max(0.7rem, var(--sc-fs-floor)); letter-spacing: 0.1em; text-transform: uppercase; color: var(--sc-fg-2); }
      .where { margin: var(--sc-space-1, 4px) 0 0; color: var(--sc-fg-0); font: 600 1.75rem / 1.15 var(--sc-font-display); overflow-wrap: anywhere; }
      .where .sys, .where .sep { color: var(--sc-fg-1); font-size: 1rem; font-weight: 400; }
      .where.unknown { color: var(--sc-fg-2); font-size: 0.95rem; }
      .facts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-1, 4px) var(--sc-space-4, 16px); margin-top: var(--sc-space-1, 4px); }
      .ship { margin: 0; color: var(--sc-fg-2); font-size: 0.85rem; }
      .zones { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; color: var(--sc-fg-2); font-size: 0.8125rem; }
      .zone { padding: 0 8px; border: 1px solid var(--sc-accent); border-radius: 999px; color: var(--sc-fg-2); font-size: max(0.75rem, var(--sc-fs-floor)); }
      .zone.warn { border-color: var(--sc-warning); color: var(--sc-warning); }
      .zone.unknown { border-color: var(--sc-border); color: var(--sc-fg-2); }
      .fresh { margin: 4px 0 0; color: var(--sc-fg-2); font-size: 0.8125rem; }
      .app-off { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); margin: var(--sc-space-2, 8px) 0 0; font-size: max(0.8125rem, var(--sc-fs-floor)); }
      /* Phones cannot start the desktop app (the action hides itself): the state words alone say nothing new there. */
      @media (max-width: 749px) { .app-off { display: none; } }
      .connect { display: flex; flex-direction: column; gap: var(--sc-space-1, 4px); max-width: 44ch; margin-block: auto; color: var(--sc-fg-0); }
      .connect-title { font: 600 1.5rem / 1.2 var(--sc-font-display); color: var(--sc-fg-0); }
      .connect-go { margin-top: var(--sc-space-2, 8px); }
      .h { margin: 0; font-size: 0.8125rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); }
      .log-head { display: flex; align-items: center; justify-content: space-between; }
      ul { list-style: none; margin: 0; padding: 0; }
      li { display: flex; align-items: center; gap: var(--sc-space-3, 12px); padding: 4px 0; border-bottom: 1px solid var(--sc-border); font-size: 0.875rem; }
      li.undone .text { text-decoration: line-through; color: var(--sc-fg-2); }
      .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .toast {
        position: fixed; z-index: 50; left: 50%; transform: translateX(-50%); bottom: var(--sc-lane-transient-bottom, 16px); /* transient row of the phone bottom lane; --sc-float-bottom on a wide window */
        display: flex; align-items: center; gap: var(--sc-space-3, 12px); max-width: min(480px, calc(100vw - 2 * var(--sc-space-3, 12px)));
        padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: var(--sc-radius, 10px);
        background: var(--sc-surface, #111); box-shadow: 0 8px 28px rgb(0 0 0 / 0.45);
      }
      @media (max-width: 1023px) { .now { grid-template-columns: minmax(0, 1fr); } .mapcol { flex: none; height: clamp(260px, 46svh, 480px); } .stage.tall { min-height: 320px; } }
      @media (min-width: 761px) and (max-width: 1099px) { .sky::after { background: linear-gradient(90deg, var(--_deep) 22%, transparent 72%), linear-gradient(0deg, var(--_deep) 30%, transparent 78%); opacity: 0.9; } }
      @media (max-width: 760px) {
        /* The step to do comes before the map; the run bar's words get the full width. */
        .now { display: flex; flex-direction: column; }
        .deck { display: contents; }
        .phead { min-height: 0; }
        .mapcol { order: 3; }
        .run { flex-wrap: wrap; width: 100%; }
        .run-t { flex: 1; }
        .run-e { order: 3; width: 100%; padding: 0 var(--sc-space-2, 8px) var(--sc-space-1, 4px); }
        .stage { padding: 112px var(--sc-space-4, 16px) var(--sc-space-4, 16px); }
        .anchor { max-width: none; }
        .sky::after { background: linear-gradient(0deg, var(--_deep) 45%, transparent 90%); }
        .toast { left: var(--sc-fab-clear-inline, 12px); right: var(--sc-fab-clear-inline, 12px); transform: none; max-width: none; }
      }
    `,
  ],
})
export class HqNowComponent {
  readonly live = inject(HqLiveService);
  private readonly conn = inject(HqAppConnectionService);
  private readonly pathSig = inject(HQ_NOW_PATH);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly toastEl = viewChild<ElementRef<HTMLElement>>('toast');

  private readonly focus = inject(NachschubFocusService);
  private readonly ns = inject(NachschubService);
  private readonly einsatzSvc = inject(HqEinsatzService);
  private readonly supplies = inject(HqSuppliesService);

  readonly tray = NACHSCHUB_ICON_PATHS;
  /** Under the HQ page frame (beta, concept hq-redesign-prototype) the frame's page header carries the title. */
  readonly headless = input(false);
  readonly planen = hqPage('planen');
  readonly menuOpen = signal(false);
  private readonly pickedEinsatz = signal<string | null>(null);

  /** The Nachschub Jetzt serves (the one in focus in Planen). */
  readonly nachschub = computed(() => this.focus.current());
  /** The focused Nachschub finished and sits in the archive: Jetzt keeps its route and says so (it does not jump to another one). */
  readonly archivedFocus = computed(() => this.nachschub()?.status === 'archived');
  /** Its Einsatz bundle; without a Nachschub bundle the current loose Einsatz (planned the older way) still runs here. */
  readonly bundle = computed<Einsatz[]>(() => {
    const n = this.nachschub();
    const own = n ? this.einsatzSvc.ofPackage(n.id) : [];
    if (own.length) return own;
    const loose = currentEinsatz(this.einsatzSvc.upcoming().filter((e) => !e.packageId));
    return loose ? [loose] : [];
  });
  readonly activeEinsatz = computed<Einsatz | null>(() => {
    const list = this.bundle();
    return list.find((e) => e.id === this.pickedEinsatz()) ?? list.find((e) => e.steps.some((s) => s.state === 'todo')) ?? list[list.length - 1] ?? null;
  });
  readonly activeIndex = computed(() => this.bundle().findIndex((e) => e.id === this.activeEinsatz()?.id));
  private readonly steps = computed<readonly EinsatzStep[]>(() => [...(this.activeEinsatz()?.steps ?? [])].sort((a, b) => a.ord - b.ord));
  readonly total = computed(() => this.steps().length);
  readonly doneCount = computed(() => this.steps().filter((s) => s.state === 'done').length);
  readonly shownStep = computed(() => Math.min(this.doneCount() + 1, this.total()));
  readonly nextStep = computed(() => this.steps().find((s) => s.state === 'todo') ?? null);
  readonly upcoming = computed(() => {
    const next = this.nextStep();
    return this.steps().filter((s) => s.state === 'todo' && s.ord !== next?.ord).slice(0, UPCOMING);
  });
  /** The step finished last, so one tap takes it back (by hand or by the SCC-App). */
  readonly lastDone = computed(() =>
    this.steps()
      .filter((s) => s.state === 'done' && s.doneAt)
      .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''))[0] ?? null,
  );
  readonly graphSteps = computed<RouteGraphStep[]>(() =>
    this.steps().map((s) => ({ ord: s.ord, kind: s.kind, label: s.label, location: s.location, system: s.system, state: s.state })),
  );
  readonly filterKey = computed(() => routeFilterKey(this.nachschub()?.id ?? null, this.activeEinsatz()?.id ?? null));
  readonly switchable = computed(() =>
    this.ns.active().map((n) => {
      const p = this.ns.evaluation(n.id)?.progress ?? { done: 0, total: 0 };
      return { id: n.id, name: n.name, done: p.done, total: p.total };
    }),
  );
  /** Places of this route that another active Nachschub also needs (a quiet clickable hint on the route). */
  readonly sharedStops = computed<RouteSharedStop[]>(() => {
    const mine = this.nachschub();
    const here = new Set(this.steps().filter((s) => s.state === 'todo' && s.location).map((s) => (s.location as string).toLowerCase()));
    if (!mine || !here.size) return [];
    const out: RouteSharedStop[] = [];
    for (const n of this.ns.active()) {
      if (n.id === mine.id) continue;
      for (const e of this.einsatzSvc.ofPackage(n.id)) {
        for (const s of e.steps) {
          const loc = (s.location ?? '').toLowerCase();
          if (s.state === 'todo' && loc && here.has(loc) && !out.some((o) => o.location.toLowerCase() === loc)) {
            out.push({ location: s.location as string, nachschubId: n.id, name: n.name });
          }
        }
      }
    }
    return out;
  });

  otherNachschubAt(location: string | null): string | null {
    if (!location) return null;
    return this.sharedStops().find((s) => s.location.toLowerCase() === location.toLowerCase())?.name ?? null;
  }

  choose(id: string): void {
    this.focus.select(id);
    this.pickedEinsatz.set(null);
    this.menuOpen.set(false);
  }

  pickEinsatz(id: string): void {
    this.pickedEinsatz.set(id);
  }

  /** "Schritt erledigt": ticks the step (the SCC-App ticks the same steps by itself, both land in the same state). */
  finish(ord: number): void {
    const e = this.activeEinsatz();
    if (!e) return;
    this.syncGather(e, ord, true);
    this.einsatzSvc.toggleStep(e.id, ord);
  }

  undoLast(ord: number): void {
    const e = this.activeEinsatz();
    if (!e) return;
    this.syncGather(e, ord, false);
    this.einsatzSvc.unmarkStep(e.id, ord);
  }

  /** A pickup step of a gather line ticks (or un-ticks) that stop on the line, so Planen shows the same progress. */
  private syncGather(e: Einsatz, ord: number, done: boolean): void {
    const st = e.steps.find((x) => x.ord === ord);
    if (!st?.supplyId || st.kind !== 'pickup' || (st.state === 'done') === done) return;
    const line = this.supplies.items().find((i) => i.id === st.supplyId);
    const idx = line?.gather ? gatherStopIndex(line.gather, st.location, done) : null;
    if (line && idx !== null) this.supplies.tickGatherStop(line.id, idx, done);
  }


  readonly PREVIEW = PREVIEW;
  readonly label = eventLabel;
  readonly logOpen = signal(false);
  readonly location = computed(() => readLocation(this.live.state()));
  readonly ship = computed(() => {
    const g = this.game();
    return (g?.live ? g.game.ship : null) ?? readShip(this.live.state());
  });
  readonly contracts = computed(() => readContracts(this.live.state()));
  readonly path = this.pathSig;
  readonly preview = computed(() => this.live.events().slice(0, PREVIEW));
  readonly placeName = formatLocationName;
  /** Re-evaluates the life sign's age while the page stays open without new data. */
  private readonly clock = signal(Date.now());
  readonly gameLive = computed(() => isGameLive(this.live.state(), this.live.events(), this.clock()));
  /** Released Game Telemetry values (`state.game`); while they are live, their ship and place outrank the log's. */
  readonly game = computed(() => readGame(this.live.state(), this.live.events(), this.clock()));
  readonly gamePlace = computed(() => {
    const g = this.game();
    const path = g?.live ? g.game.place : [];
    return path.length ? { outer: path.slice(0, -1).join(' › '), name: path[path.length - 1] } : null;
  });
  /** The body the planet of the stage shows, from the game's own path, else from the place the log named. */
  readonly world = computed(() => {
    const g = this.game();
    if (g?.live && g.game.place.length) return worldOf(...g.game.place);
    const at = this.location();
    if (!at) return worldOf();
    const info = placeInfo(at.name);
    return worldOf(info.system, info.body, info.name);
  });
  readonly worldPlace = computed(() => this.gamePlace()?.name ?? this.location()?.name ?? null);
  protected readonly narrow = mediaSignal('(max-width: 760px)');
  /** Beside the route the planet runs out of a low stage; alone it fills the page's height. */
  protected readonly disc = { x: 0.82, y: 0.58, r: 0.72 };
  protected readonly discTall = { x: 0.7, y: 0.45, r: 0.4 };
  protected readonly discPhone = { x: 0.76, y: 0.2, r: 0.34 };
  readonly zones = computed(() => {
    const g = this.game();
    return zonesWithGame(readZones(this.live.events()), g?.live ? g.game.armistice : null);
  });
  /** Fuel and hangar hints of the running session (#1193); the clock lets the fuel hint expire on its own. */
  readonly fuelLow = computed(() => readFuelLow(this.live.events(), this.clock()));
  readonly hangarQueue = computed(() => readHangarQueue(this.live.events(), this.clock()));

  hangarHintKey(h: HangarQueueHint): string {
    if (h.position === null) return 'hq.now.hint.hangarQueued';
    return h.waitSec === null ? 'hq.now.hint.hangar' : 'hq.now.hint.hangarWait';
  }

  hangarMinutes(h: HangarQueueHint): number {
    return h.waitSec === null ? 0 : Math.max(1, Math.round(h.waitSec / 60));
  }
  readonly lastSignal = computed(() => presenceAt(this.live.state()) ?? this.live.stateUpdatedAt());
  /** Signed-in app without any live state yet: the app is there, only the opt-in sync or the game is missing. */
  /** The desktop app's state, shared with the Next-step card on Start. */
  readonly appStatus = this.conn.status;
  readonly appAction = computed(() => hqAppAction(this.appStatus()));
  readonly connectTitle = computed(() => {
    const st = this.appStatus();
    if (st === 'missing') return 'hq.now.connect.titleMissing';
    return st === 'off' ? 'hq.now.connect.titleOff' : 'hq.now.connect.syncOffTitle';
  });

  private timer: ReturnType<typeof setTimeout> | null = null;

  private readonly eventHq = inject(EventHqService);
  /** The place the reader waved off with "Nicht jetzt"; the offer stays away until the position changes. */
  private readonly waved = signal<string | null>(null);
  readonly offer = computed(() => this.eventHq.offer(this.waved(), this.focus.selected()?.id ?? null, this.clock()));
  readonly offerName = computed(() => this.location() ? formatLocationName(this.location()!.name) : '');
  readonly offerEventName = computed(() => this.eventHq.eventById(this.offer()?.eventId)?.name ?? '');

  takeOffer(id: string): void {
    this.focus.select(id);
    this.pickedEinsatz.set(null);
  }

  waveOff(): void {
    this.waved.set(this.eventHq.placeKey());
  }

  constructor() {
    this.eventHq.ensure();
    const ticker = setInterval(() => this.clock.set(Date.now()), PRESENCE_TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(ticker));
    effect(() => {
      const t = this.live.toast();
      untracked(() => {
        if (this.timer) clearTimeout(this.timer);
        this.timer = t ? setTimeout(() => this.flyIntoLog(), TOAST_MS) : null;
      });
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.timer) clearTimeout(this.timer);
    });
  }

  /** FLIP: the toast shrinks into the first log row; reduced motion fades instead. */
  private flyIntoLog(): void {
    const el = this.toastEl()?.nativeElement;
    const row = this.host.querySelector<HTMLElement>('[data-log-first]');
    const done = (): void => this.live.dismissToast();
    if (!el || typeof el.animate !== 'function') return done();
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frames: Keyframe[];
    if (reduced || !row) {
      frames = [{ opacity: 1 }, { opacity: 0 }];
    } else {
      const a = el.getBoundingClientRect();
      const b = row.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 - (a.top + a.height / 2);
      const s = Math.min(1, b.height / Math.max(a.height, 1));
      const base = getComputedStyle(el).transform;
      const from = base === 'none' ? '' : base;
      frames = [
        { transform: from, opacity: 1 },
        { transform: `${from} translate(${dx}px, ${dy}px) scale(${s})`.trim(), opacity: 0.2 },
      ];
    }
    const anim = el.animate(frames, { duration: reduced ? 200 : 450, easing: 'ease-in', fill: 'forwards' });
    anim.onfinish = done;
    anim.oncancel = done;
  }
}
