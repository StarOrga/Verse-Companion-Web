import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { BOARD_FOLD_PARAM } from '../../admin/feedback/feedback.types';
import { isPlainLeftClick } from '../../core/modified-click.util';
import { ViewportModeService } from '../../core/viewport-mode';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { pinTone, sameRoutePath } from './dock-pins';
import { FeedbackDockService } from './feedback-dock.service';
import { NextUpComponent } from './next-up.component';
import { PanelIconComponent } from './panel-icons.component';
import { PANEL_STATIONS, PageTile, PanelStation, PanelTopic, isOwnCut, pageTiles, placeOf, stationCount, stationTopics } from './panel-topics';
import { TopicCardComponent } from './topic-card.component';
import { TopicPictureComponent } from './topic-picture.component';
import { TopicPageComponent, TopicSincePipe, topicKindKey } from './topic-text';
import type { TurnGroup } from './turn-groups';

/** Rows of a list before „Weitere zeigen“: Live holds hundreds of topics. */
const LIST_STEP = 30;
/** Drops on the „Du bist dran“ tab; what is left over reads as „+N“. */
const MAX_DROPS = 4;
/** A phone's tab row has room for one less. */
const MAX_DROPS_PHONE = 3;

/**
 * What stands on the feedback bar ("Kartei", concept 20261215-2258): the topics behind folder tabs,
 * one per step. „Du bist dran“ is a stack of cards whose next ones look out below, the other steps
 * are lists; „Seiten“ shows every page that has topics. In the pins view only a filter line stands
 * here, the page itself is the content. The dock owns the size: always the same height.
 */
@Component({
  selector: 'sc-feedback-panel',
  imports: [
    NgTemplateOutlet, RouterLink, TranslatePipe, ScActionDirective, ScTooltipDirective, NextUpComponent, PanelIconComponent,
    TopicCardComponent, TopicPictureComponent, TopicPageComponent, TopicSincePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let view = dock.shownView();
    <nav class="head" [class.is-filter]="view === 'pins'" [attr.aria-label]="(view === 'topics' ? 'feedbackDock.panel.steps' : view === 'pages' ? 'feedbackDock.panel.pageFilter' : 'feedbackDock.panel.filter') | translate">
      @if (view === 'pins') {
        @for (c of chips(); track c.station) {
          <!-- One count bubble per step instead of a drop per topic (#486); the pins on the page carry no number. -->
          <button type="button" class="chip" [attr.aria-pressed]="!dock.hiddenStations().has(c.station)" (click)="dock.toggleStation(c.station)"
                  [attr.aria-label]="('feedbackDock.panel.tab.' + label(c.station) | translate) + ', ' + ((c.count === 1 ? 'feedbackDock.panel.oneTopic' : 'feedbackDock.panel.topics') | translate: { count: c.count })">
            <b [class]="'num t-' + c.tone" aria-hidden="true">{{ c.count > 99 ? '99+' : c.count }}</b>
            <span class="is-l">{{ 'feedbackDock.panel.tab.' + label(c.station) | translate }}</span><span class="is-s">{{ 'feedbackDock.panel.short.' + label(c.station) | translate }}</span>
          </button>
        }
      } @else {
        @for (s of tabs(); track s.station) {
          @let now = view === 'pages' ? dock.pageStation() === s.station : view === 'topics' && dock.station() === s.station;
          <div class="tab" [class.is-now]="now" [class.is-you]="s.station === 'turn'">
            @if (view === 'pages') {
              <!-- In the pages view a tab narrows the tiles to its step; the same tab again shows every page (#484). -->
              <button type="button" class="go" [attr.aria-pressed]="now" (click)="dock.togglePageStation(s.station)"
                      [attr.aria-label]="('feedbackDock.panel.tab.' + label(s.station) | translate) + ' ' + s.count"
                      [scTooltip]="now ? ('feedbackDock.panel.allPages' | translate) : ''" scTooltipTier="label">
                <ng-container [ngTemplateOutlet]="tabFace" [ngTemplateOutletContext]="{ $implicit: s }" />
              </button>
            } @else {
              <!-- The open „Du bist dran“ tab steps through the groups of authors (#539). -->
              @let who = now && s.station === 'turn' ? dock.turnGroup() : null;
              <button type="button" class="go" [attr.aria-current]="now ? 'true' : null" (click)="dock.openStation(s.station)"
                      [attr.aria-label]="('feedbackDock.panel.tab.' + label(s.station) | translate) + ' ' + (who ? groupCount(who) + ', ' + only(who) : s.count)"
                      [scTooltip]="now && s.station === 'turn' ? stepHint() : ''" scTooltipTier="info">
                @if (who) {
                  <!-- ds-new: a tab whose second line says what it is narrowed to; StarUI candidate "folder tabs". -->
                  <span class="who"><span class="is-l">{{ 'feedbackDock.panel.tab.' + label('turn') | translate }}</span><span class="is-s">{{ 'feedbackDock.panel.short.' + label('turn') | translate }}</span>
                    <small [class]="'r-' + who.kind">{{ groupName(who) }}</small></span>
                  <b>{{ groupCount(who) }}</b>
                } @else {
                  <ng-container [ngTemplateOutlet]="tabFace" [ngTemplateOutletContext]="{ $implicit: s }" />
                }
              </button>
            }
            @if (s.station === 'turn' && drops().shown.length) {
              <span class="drops">
                @for (t of drops().shown; track t.id) {
                  <button type="button" [class.is-cur]="t.id === current()" [attr.aria-current]="t.id === current() ? 'step' : null" (click)="dock.openTopic(t.id)"
                          [attr.aria-label]="(kind(t) | translate) + ': ' + t.title" [scTooltip]="(kind(t) | translate) + ': ' + t.title">
                    <i [class]="'drop t-' + tone(t)"></i>
                  </button>
                }
                @if (drops().more; as n) { <small aria-hidden="true">+{{ n }}</small> }
              </span>
            }
          </div>
        }
      }
      @if (admin()) {
        <a class="board" routerLink="/admin/feedback" [queryParams]="boardQuery()" (click)="leave($event)"
           [attr.aria-label]="('adminFeedback.title' | translate) + ' ' + ('feedbackDock.adminOnly' | translate)" [scTooltip]="'adminFeedback.title' | translate" scTooltipTier="label">
          <sc-panel-icon name="board" />
        </a>
      }
    </nav>
    @if (admin()) {
      @let said = stepSaid();
      <span class="sc-sr-only" role="status" aria-atomic="true">{{ said === 'all' ? ('feedbackDock.panel.group.all' | translate) : said ? only(said) + ', ' + groupCount(said) : '' }}</span>
    }

    @if (view !== 'pins') {
      <div class="sheet" [class.is-large]="dock.large()">
        @if (dock.pointed()) { <span class="hit" aria-hidden="true" (animationend)="dock.pointed.set(false)"></span> }
        @if (dock.error(); as key) {
          <p class="err" role="alert">{{ key | translate }}
            <button type="button" scAction tier="secondary" (click)="dock.refresh()">{{ 'adminFeedback.amOrt.retry' | translate }}</button>
          </p>
        }
        @if (!dock.loaded()) {
          @if (!dock.error()) { <p class="empty" role="status">{{ 'feedbackDock.panel.loading' | translate }}</p> }
        } @else if (view === 'pages') {
          @if (tiles().length) {
            <ul class="pages">
              @for (p of tiles(); track p.path) {
                <li>
                  @if (p.path && !p.lead.panel && dock.linkOf(p.lead); as l) {
                    <a class="tile" [routerLink]="l.path" [queryParams]="l.query" (click)="visit($event, p)"><ng-container [ngTemplateOutlet]="tile" [ngTemplateOutletContext]="{ $implicit: p }" /></a>
                  } @else {
                    <button type="button" class="tile" (click)="openTile(p)"><ng-container [ngTemplateOutlet]="tile" [ngTemplateOutletContext]="{ $implicit: p }" /></button>
                  }
                </li>
              }
            </ul>
          } @else if (dock.pageStation(); as st) {
            <p class="empty"><sc-panel-icon name="done" />{{ 'feedbackDock.panel.noPagesIn' | translate: { step: ('feedbackDock.panel.tab.' + label(st) | translate) } }}
              <button type="button" scAction tier="secondary" (click)="dock.togglePageStation(null)">{{ 'feedbackDock.panel.allPages' | translate }}</button>
            </p>
          } @else {
            <p class="empty"><sc-panel-icon name="done" />{{ 'feedbackDock.panel.noPages' | translate }}</p>
          }
        } @else if (card(); as t) {
          <div class="deck">
            <sc-topic-card [topic]="t" />
            @if (dock.station() === 'turn' && !dock.large()) {
              @for (n of dock.behind(); track n.id; let i = $index) {
                <button type="button" class="peek" [style.--i]="i + 1" (click)="dock.openTopic(n.id)">
                  <i [class]="'drop t-' + tone(n)"></i><strong>{{ n.title }}</strong><small>{{ kind(n) | translate }}</small>
                </button>
              }
            }
          </div>
        } @else if (rows().length) {
          <div class="list">
            <ul>
              @for (t of rows(); track t.id) {
                <li>
                  <button type="button" class="row" (click)="dock.openTopic(t.id)">
                    <sc-topic-picture [image]="t.image" [spot]="t.spot" [tone]="tone(t)" [zoom]="2.6" [whole]="ownCut(t)" />
                    <span class="rx"><strong>{{ t.title || ('feedbackDock.pin.untitled' | translate) }}</strong>
                      <small><sc-topic-page [route]="place(t)" [here]="here(t)" [panel]="!!t.panel" /><span>{{ t.at | topicSince }}</span>
                        @if (t.state === 'declined') { <span>{{ 'feedbackDock.status.declined' | translate }}</span> }</small>
                    </span>
                    <sc-panel-icon name="next" />
                  </button>
                  @if (dock.linkOf(t); as l) {
                    <!-- #554: every topic leads to its place, also without opening its card first. -->
                    <a scAction tier="tertiary" class="to" [routerLink]="l.path" [queryParams]="l.query" (click)="goTo($event, t)"
                       [attr.aria-label]="('feedbackDock.panel.goTo' | translate) + ': ' + t.title" [scTooltip]="(t.panel ? 'feedbackDock.panel.toPanel' : 'feedbackDock.panel.toSpot') | translate"><sc-panel-icon name="go" /></a>
                  }
                </li>
              }
            </ul>
            @if (rest(); as n) {
              <button type="button" scAction tier="secondary" class="more" (click)="limit.set(limit() + step)">{{ 'feedbackDock.panel.more' | translate: { count: n } }}</button>
            } @else if (hintKey(); as key) {
              <p>{{ key | translate }}</p>
            }
          </div>
        } @else if (dock.station() === 'turn') {
          @let g = dock.turnGroup();
          <div class="idle">
            <p class="empty"><sc-panel-icon name="done" />{{ g ? ('feedbackDock.panel.group.empty' | translate: { name: groupName(g) }) : ('adminFeedback.amOrt.empty' | translate) }}</p>
            @if (admin()) { <sc-next-up /> }
          </div>
        } @else {
          <p class="empty"><sc-panel-icon name="done" />{{ 'feedbackDock.panel.empty' | translate }}</p>
        }
      </div>
    }

    <ng-template #tabFace let-s>
      <sc-panel-icon [name]="s.station" />
      <span class="is-l">{{ 'feedbackDock.panel.tab.' + label(s.station) | translate }}</span><span class="is-s">{{ 'feedbackDock.panel.short.' + label(s.station) | translate }}</span>
      <b>{{ s.count }}</b>
    </ng-template>

    <ng-template #tile let-p>
      <span class="shot">
        <sc-topic-picture [image]="p.image" [whole]="p.whole" />
        <em>@for (t of p.topics.slice(0, 6); track t.id) { <i [class]="'drop t-' + tone(t)"></i> }</em>
      </span>
      <span class="cap"><strong><sc-topic-page [route]="p.route" [panel]="!!p.lead.panel" /></strong>
        <small>{{ p.here ? ('feedbackDock.panel.here' | translate) : ((p.topics.length === 1 ? 'feedbackDock.panel.oneTopic' : 'feedbackDock.panel.topics') | translate: { count: p.topics.length }) }}@if (p.hint) { · {{ p.hint }} }</small></span>
    </ng-template>
  `,
  styles: [`
    /* ds-new: folder tabs on a docked panel, the active tab and the sheet below are one surface; StarUI candidate "folder tabs". */
    :host { --tab: color-mix(in srgb, var(--sc-accent) 14%, #0f2c3e); --line: var(--sc-dock-line);
      display: flex; flex-direction: column; min-height: 0; color: var(--sc-fg-0); font-size: max(14px, var(--sc-fs-floor)); line-height: 1.4; }
    button { font: inherit; }
    .is-s { display: none; }
    .drop { flex: none; display: block; width: 12px; height: 12px; border-radius: 50% 50% 50% 2px; background: var(--sc-fg-2); }
    .t-accent { background: var(--sc-accent); } .t-hot { background: var(--sc-accent-hot); } .t-warning { background: var(--sc-warning); }
    .head { position: relative; flex: none; display: flex; height: 48px; box-sizing: border-box; padding: 8px 0 0 8px; white-space: nowrap; }
    .head:not(.is-filter)::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--line); }
    .tab { position: relative; display: flex; align-items: center; padding: 0 14px; border-radius: 8px 8px 0 0; transition: background 0.16s ease; }
    .tab:not(.is-now):hover { background: color-mix(in srgb, var(--sc-accent) 7%, transparent); }
    .tab.is-now { z-index: 1; background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 10%, var(--tab)), var(--tab));
      box-shadow: inset 0 1px 0 color-mix(in srgb, var(--sc-accent) 60%, transparent), inset 1px 0 0 var(--line), inset -1px 0 0 var(--line); }
    /* The feet that carry the tab into the sheet. */
    .tab.is-now::before, .tab.is-now::after { content: ''; position: absolute; bottom: 0; width: 8px; height: 8px; }
    .tab.is-now::before { right: 100%; background: radial-gradient(circle at 0 0, transparent 7px, var(--line) 7px 8px, var(--tab) 8px); }
    .tab.is-now::after { left: 100%; background: radial-gradient(circle at 100% 0, transparent 7px, var(--line) 7px 8px, var(--tab) 8px); }
    .tab:first-child.is-now::before { display: none; }
    .go { display: flex; align-items: center; gap: 8px; align-self: stretch; padding: 0; border: 0; background: none; color: var(--sc-fg-1); cursor: pointer; }
    /* The whole tab is the target, the drops lie on top of it. */
    .go::before { content: ''; position: absolute; inset: 0; }
    .go sc-panel-icon { display: none; }
    .go b { font-weight: 600; color: var(--sc-fg-2); font-variant-numeric: tabular-nums; }
    .tab:hover .go, .is-now .go { color: var(--sc-fg-0); }
    .is-now .go { font-weight: 600; }
    .is-now .go b { color: var(--sc-accent); }
    .is-you:has(.drops) .go b { display: none; }
    /* As wide as the tab was: a long name is cut, the tooltip and the label have it whole. */
    .who { display: flex; flex-direction: column; max-width: 96px; line-height: 1.2; text-align: left; }
    /* The name's colour is the role (#553). ds-new: the line stands on the canvas colour, on the tab's own blue red and copper stay below AA. */
    .who small { align-self: flex-start; max-width: 100%; box-sizing: border-box; padding: 0 4px; overflow: hidden; text-overflow: ellipsis; border-radius: 4px; background: var(--sc-bg-0); font-size: max(13px, var(--sc-fs-floor)); font-weight: 500; }
    .who .r-admin { color: var(--sc-accent-hot); } .who .r-collaborator { color: var(--sc-accent-collab); } .who .r-viewer { color: var(--sc-accent); }
    .drops { position: relative; display: flex; align-items: center; margin: 0 -4px 0 8px; }
    .drops button { display: grid; place-items: center; width: 20px; height: 32px; padding: 0; border: 0; background: none; cursor: pointer; }
    .drops .drop { transition: transform 0.16s ease; }
    .drops button:hover .drop { transform: scale(1.3); }
    .drops .is-cur { width: 24px; }
    .drops .is-cur .drop { box-shadow: 0 0 0 2px var(--sc-bg-0), 0 0 0 4px var(--sc-fg-0); }
    .drops small { padding: 0 4px; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .board { flex: none; display: grid; place-items: center; width: 40px; height: 47px; margin: -8px 0 0 auto; color: var(--sc-accent-hot); transition: background 0.16s ease; }
    .board:hover { background: color-mix(in srgb, var(--sc-accent-hot) 12%, transparent); }
    .head.is-filter { align-items: center; gap: 8px; padding: 0 0 0 12px; }
    .is-filter .board { height: 48px; margin-top: 0; }
    .chip { display: flex; align-items: center; gap: 4px; height: 32px; padding: 0 12px; border: 0; border-radius: 999px; background: none;
      box-shadow: inset 0 0 0 1px var(--line); color: var(--sc-fg-2); font-size: max(13px, var(--sc-fs-floor)); font-weight: 500; cursor: pointer; }
    .chip { padding-left: 6px; }
    .chip span { margin-left: 4px; }
    /* ds-new: count bubble of a filter chip, in the tone of its step's pins; switched off it stays readable but grey. Same shape as the dock's view count. */
    .num { display: grid; place-items: center; min-width: 20px; height: 20px; box-sizing: border-box; padding: 0 4px; border-radius: 999px;
      background: var(--sc-fg-2); color: var(--sc-bg-0); font-size: 13px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
    .chip[aria-pressed='true'] { background: color-mix(in srgb, var(--sc-accent) 10%, transparent); color: var(--sc-fg-0); }
    .chip[aria-pressed='true'] .num.t-accent { background: var(--sc-accent); }
    .chip[aria-pressed='true'] .num.t-warning { background: var(--sc-warning); }
    .chip[aria-pressed='true'] .num.t-hot { background: var(--sc-accent-hot); color: var(--sc-fg-0); }
    .chip:hover { background: color-mix(in srgb, var(--sc-accent) 20%, transparent); }

    .sheet { position: relative; flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; background: linear-gradient(180deg, var(--tab), #0f2c3e); }
    /* ds-ok: the spot flash of the pins layer, on the panel itself: it is the place of a topic about it (#561). */
    .hit { position: absolute; inset: 0; z-index: 5; pointer-events: none; border: 2px solid var(--sc-accent); border-radius: 4px;
      background: color-mix(in srgb, var(--sc-accent) 14%, transparent); animation: hit-blink 1s ease-in-out 2 both; }
    @keyframes hit-blink { 0%, 100% { opacity: 0; } 25%, 65% { opacity: 1; } }
    @keyframes hit-still { from, to { opacity: 1; } }
    .err { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 8px 12px 0 16px; color: var(--sc-danger); }
    .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 16px; color: var(--sc-fg-1); text-align: center; --icon: 40px; --icon-stroke: 1.4; }
    .empty sc-panel-icon { color: var(--sc-success); }
    /* Nothing waits: the empty line and what comes next stand in the middle together. */
    .idle { flex: 1 1 0; min-height: 0; overflow: auto; scrollbar-width: thin; display: flex; flex-direction: column; align-items: center; }
    .idle .empty:has(+ sc-next-up) { margin-bottom: 0; }
    .idle sc-next-up { flex: none; margin-bottom: auto; }

    .deck { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; padding: 12px; }
    .deck sc-topic-card { position: relative; z-index: 4; flex: 1 1 0; min-height: 0; }
    /* ds-new: the next cards look out under the front one and come forward on a click; StarUI candidate "card stack". */
    .peek { position: relative; z-index: calc(4 - var(--i)); flex: none; display: flex; align-items: center; gap: 8px; height: 42px; margin-top: -8px; padding: 8px 16px 0;
      border: 1px solid var(--line); border-top: 0; border-radius: 0 0 8px 8px; background: color-mix(in srgb, #133549, #0a1e2b calc(var(--i) * 22%));
      box-shadow: 0 8px 12px -6px rgba(0, 0, 0, 0.5); color: var(--sc-fg-1); text-align: left; cursor: pointer; transition: background 0.16s ease, transform 0.22s var(--sc-dock-ease); }
    .peek:hover { background: color-mix(in srgb, var(--sc-accent) 22%, #133549); color: var(--sc-fg-0); transform: translateY(4px); }
    .peek strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
    .peek small { font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    /* Writing takes the room of the cards below. */
    .deck:has(sc-topic-card.is-writing) .peek { display: none; }

    .list { flex: 1 1 0; min-height: 0; overflow: auto; scrollbar-width: thin; }
    ul { margin: 0; padding: 0; list-style: none; }
    .list ul { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
    .list li { position: relative; }
    .row { display: flex; align-items: center; width: 100%; height: 88px; padding: 0; overflow: hidden; border: 1px solid color-mix(in srgb, var(--line) 60%, transparent); border-radius: 8px;
      background: var(--sc-bg-0); box-shadow: 0 6px 14px -6px rgba(0, 0, 0, 0.6); color: var(--sc-fg-0); text-align: left; cursor: pointer; transition: border-color 0.16s ease, background 0.16s ease; }
    .row:hover { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 8%, var(--sc-bg-0)); }
    .row sc-topic-picture { flex: none; align-self: stretch; width: 164px; margin-right: 16px; }
    .rx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .rx strong { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; font-weight: 600; font-size: 15px; line-height: 1.35; text-wrap: balance; overflow-wrap: anywhere; }
    .rx small { display: flex; gap: 12px; overflow: hidden; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); white-space: nowrap; }
    /* The link lies on the row, before its chevron. */
    .to { position: absolute; right: 40px; top: 50%; transform: translateY(-50%); }
    .list li:has(.to) .rx { padding-right: 48px; }
    .row > sc-panel-icon { margin: 0 12px; color: var(--sc-fg-2); transition: transform 0.16s ease, color 0.16s ease; }
    .row:hover > sc-panel-icon { color: var(--sc-accent); transform: translateX(4px); }
    .list p { margin: 0; padding: 0 16px 16px; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .more { display: flex; margin: 0 auto 16px; }

    /* ds-new: page tile with a page picture and the drops of its topics; StarUI candidate "page tile". */
    .pages { flex: 1 1 0; min-height: 0; overflow: auto; scrollbar-width: thin; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: minmax(160px, 1fr); gap: 16px 12px; padding: 16px; }
    .pages li { display: flex; min-height: 0; }
    .tile { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sc-fg-0); text-align: left; text-decoration: none; cursor: pointer; }
    .shot { position: relative; flex: 1; min-height: 0; overflow: hidden; border-radius: 4px; }
    .shot sc-topic-picture { position: absolute; inset: 0; }
    .shot::after { content: ''; position: absolute; inset: 0; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--line); transition: box-shadow 0.16s ease; }
    .tile:hover .shot::after { box-shadow: inset 0 0 0 2px var(--sc-accent); }
    .shot em { position: absolute; left: 8px; bottom: 8px; display: flex; gap: 4px; }
    .shot .drop { width: 14px; height: 14px; box-shadow: 0 0 0 2px var(--sc-bg-0); }
    .cap { flex: none; display: flex; flex-direction: column; }
    .cap strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    .cap small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); }

    :is(.go, .drops button, .board, .chip, .peek, .row, .tile):focus-visible { outline: none; }
    .go:focus-visible::before { border-radius: 8px 8px 0 0; box-shadow: var(--sc-focus-ring-inset); }
    :is(.drops button, .board, .chip, .peek, .tile):focus-visible { border-radius: 4px; box-shadow: var(--sc-focus-ring-inset); }
    .chip:focus-visible { border-radius: 999px; }
    .row:focus-visible { border-color: var(--sc-accent); box-shadow: var(--sc-focus-ring-inset); }

    @media (max-height: 640px) { .peek { display: none; } }
    @media (max-width: 720px) {
      .is-l { display: none; } .is-s { display: inline; }
      .head:not(.is-filter) { padding-left: 4px; }
      .tab { padding: 0 2px; } .tab.is-now { padding: 0 8px; }
      .go { min-width: 40px; min-height: 0; justify-content: center; gap: 4px; }
      .tab:not(.is-now) .go sc-panel-icon { display: block; }
      .tab:not(.is-now) :is(.is-s, .drops) { display: none; }
      .is-you:not(.is-now):has(.drops) .go b { display: block; color: var(--sc-accent-hot); }
      /* The drops repeat the cards below, so they stay small here; the cards and „Später“ are the full-size targets. */
      .who { max-width: 84px; }
      .is-you { min-width: 0; } .drops { margin-left: 4px; min-width: 0; overflow: hidden; }
      .drops button { width: 18px; min-width: 0; height: 40px; min-height: 0; } .drops small { padding: 0 2px; }
      .board { width: 40px; min-width: 0; }
      .chip { height: 40px; min-height: 0; padding: 0 8px; }
      .peek:nth-of-type(n + 3), .deck:has(.is-ask) .peek:nth-of-type(n + 2) { display: none; }
      .row sc-topic-picture { width: 104px; margin-right: 12px; }
      .pages { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (prefers-reduced-motion: reduce) { .tab, .peek, .row, .row > sc-panel-icon, .drops .drop, .shot::after { transition: none; } .hit { animation: hit-still 2s; } }
  `],
})
export class FeedbackPanelComponent {
  protected readonly dock = inject(FeedbackDockService);

  private readonly phone = inject(ViewportModeService).phone;

  /** An admin in their own view: the way to the Feedback-Board shows. */
  readonly admin = input(false);

  private readonly translate = inject(TranslateService);

  protected readonly step = LIST_STEP;
  protected readonly kind = topicKindKey;
  protected readonly limit = linkedSignal<PanelStation, number>({ source: this.dock.station, computation: () => LIST_STEP });

  protected readonly tabs = computed(() =>
    PANEL_STATIONS.map((station) => ({ station, count: stationCount(stationTopics(this.dock.topics(), station).length) })),
  );
  protected readonly current = computed(() => (this.dock.station() === 'turn' ? (this.dock.shownTopic()?.id ?? null) : null));
  /** The drops of the waiting topics: a window that always holds the one in front. */
  protected readonly drops = computed(() => {
    const turn = this.dock.turnStack();
    const at = Math.max(0, turn.findIndex((t) => t.id === this.current()));
    const max = this.phone() ? MAX_DROPS_PHONE : MAX_DROPS;
    const from = Math.min(Math.max(0, at - max + 2), Math.max(0, turn.length - max));
    return { shown: turn.slice(from, from + max), more: Math.max(0, turn.length - max) };
  });
  /** The steps that have pins on this page, each with how many (#486) and the tone of its first pin. */
  protected readonly chips = computed(() => {
    const pins = this.dock.pagePins();
    return PANEL_STATIONS.map((station) => {
      const own = pins.filter((p) => p.station === station);
      return { station, count: own.length, tone: own.length ? pinTone(own[0].state) : null };
    }).filter((c) => c.count > 0);
  });

  /** Every band of the board folded, the topic on show (or opened last) picked (#474); a null topic drops out of the URL. */
  protected readonly boardQuery = computed(() => ({ [BOARD_FOLD_PARAM]: 1, topic: this.dock.shownTopic()?.id ?? this.dock.lastTopicId() }));

  protected readonly card = computed(() => (this.dock.station() === 'turn' ? this.dock.front() : this.dock.detail()));
  /** „Du bist dran“ keeps to its group: a group without topics shows the empty line, never everyone's list (#553). */
  private readonly all = computed(() => (this.dock.station() === 'turn' ? this.dock.turnStack() : stationTopics(this.dock.topics(), this.dock.station())));
  protected readonly rows = computed(() => this.all().slice(0, this.limit()));
  protected readonly rest = computed(() => Math.max(0, this.all().length - this.limit()));
  protected readonly hintKey = computed(() => {
    const station = this.dock.station();
    if (station === 'received') return 'feedbackDock.panel.hintReceived';
    return station === 'in_progress' ? 'feedbackDock.path.waitDay' : null;
  });
  protected readonly tiles = computed<PageTile[]>(() => pageTiles(this.dock.topics(), this.dock.route(), this.dock.pageStation()));

  protected readonly ownCut = isOwnCut;

  /**
   * What the open „Du bist dran“ tab is narrowed to, for assistive tech: the group, or 'all' once a
   * group gave way to everyone. Null until a first step.
   */
  protected readonly stepSaid = linkedSignal<{ open: boolean; group: TurnGroup | null }, TurnGroup | 'all' | null>({
    source: () => ({ open: this.dock.shownView() === 'topics' && this.dock.station() === 'turn', group: this.dock.turnGroup() }),
    computation: ({ open, group }, before) => (open ? (group ?? (before?.value ? 'all' : null)) : null),
  }).asReadonly();

  /** What a step is called: an admin's „Du bist dran“ holds what waits on all admins, so it names the team (#553). */
  protected label(station: PanelStation): PanelStation | 'team' {
    return station === 'turn' && this.admin() ? 'team' : station;
  }

  protected groupCount(g: TurnGroup): string {
    return stationCount(g.count);
  }

  /** The admin's username, or what the joint group is called. */
  protected groupName(g: TurnGroup): string {
    return g.name ?? (this.translate.instant(`profile.roles.${g.kind}`) as string);
  }

  /** The open tab's tooltip: whose topics show, and whose the next click brings. Empty when there is nothing to step through. */
  protected stepHint(): string {
    const now = this.dock.turnGroup();
    const next = this.dock.nextTurnGroup();
    if (!now && !next) return '';
    const then = this.translate.instant('feedbackDock.panel.group.next', {
      what: next ? this.only(next) : this.translate.instant('feedbackDock.panel.group.all'),
    }) as string;
    return now ? `${this.only(now)}. ${then}` : then;
  }

  /** "nur Ada (Admin)": the role is told by the name's colour, here in words for assistive tech and the tooltip. */
  protected only(g: TurnGroup): string {
    const role = this.translate.instant(`profile.roles.${g.kind}`) as string;
    return this.translate.instant('feedbackDock.panel.group.only', { name: g.name ? `${g.name} (${role})` : role }) as string;
  }

  protected tone(t: PanelTopic) {
    return pinTone(t.state);
  }

  protected readonly place = placeOf;

  protected here(t: PanelTopic): boolean {
    return sameRoutePath(placeOf(t), this.dock.route());
  }

  /** A page tile: the plain click goes there and switches to its pins, at the one it leads to. */
  protected visit(ev: MouseEvent, tile: PageTile): void {
    if (isPlainLeftClick(ev)) this.dock.goToPage(tile);
  }

  /** The link on a row: the topic's page with its bubble open (#554). */
  protected goTo(ev: MouseEvent, t: PanelTopic): void {
    if (isPlainLeftClick(ev)) this.dock.goToSpot(t.id);
  }

  /** A tile that is no page to go to (none stored, or the panel itself): its one topic, or the step its newest topic is in. A stack opens on that very card. */
  protected openTile(tile: PageTile): void {
    const [first] = tile.topics;
    if (tile.topics.length === 1 || first.station === 'turn') this.dock.openTopic(first.id);
    else this.dock.openStation(first.station);
  }

  /** The board takes the whole page: the panel does not stay in front of it. */
  protected leave(ev: MouseEvent): void {
    if (isPlainLeftClick(ev)) this.dock.close();
  }
}
