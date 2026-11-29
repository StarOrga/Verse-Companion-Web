import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked, input } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterOutlet } from '@angular/router';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { LocaleService } from '../core/locale/locale.service';
import { NewsService } from './news.service';
import { findInStack, findTotal, type FindGroup } from './patch-find';
import { PatchFindResultsComponent } from './patch-find-results.component';
import { tokenizeQuery } from './patch-search';
import { PatchMonitorComponent } from './patch-monitor.component';
import type { StabilityVerdict } from './patch-stability';
import { PatchStabilityService } from './patch-stability.service';
import { buildPatchStack, stackCards, type StackCard } from './patch-stack';
import { computePatchForecast } from './patch-stats';
import { TEASER_BOX, TeaserStripDirective, teaserFit, type TeaserBox, type TeaserFit } from './patch-teaser';
import type { RoadmapCard } from './roadmap';
import { RoadmapService, threadSlugOf } from './roadmap.service';
import { relativeTime } from './relative-time';
import { StabilityChipComponent, StabilityChipData, chipFromVerdict } from './stability-chip.component';
import { subVersionRows, type SubVersionRow } from './patch-timeline';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * `/verse/patches` — the patch board (2026-09-04 rethink, design Ⓚ).
 *
 * Four rounds of concept iterations replaced the band stack (search, roadmap
 * wall, cadence carousel, newest-per-channel, two chip rows, history) with
 * exactly two things: a search field and a TIME STACK — future on top, now in
 * the middle, past below, on one spine — with three cards open on arrival (the
 * next patch, the live one, the one it replaced) and everything older folded.
 * Status is a WORD in a colour on every card; the live card dominates.
 *
 * Nothing that used to be on the board is gone from the app: every detail
 * moved into the patch DOSSIER, a routed overlay one click away
 * (`/verse/patches/:line`, rendered through the outlet below so the board stays
 * behind it). The two chip filters are the one deliberate removal — "die
 * Patch-Auswahl neben der Suche macht keinen Sinn, wir haben die Patches ja
 * schon übersichtlich unten" — the stack IS the selection.
 *
 * Search on this level finds PATCHES: cards get a hit count from their note
 * titles, the bullet points of loaded notes and their roadmap items, and the
 * query travels into the dossier (`?q=`) so a click lands on the highlighted
 * hits without retyping.
 */
@Component({
  selector: 'sc-patch-board',
  standalone: true,
  imports: [
    TranslatePipe, RouterLink, RouterOutlet, PatchMonitorComponent,
    StabilityChipComponent, PatchFindResultsComponent,
    TeaserStripDirective,
    ScTooltipDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="board">
      @if (!embedded()) {
      <header class="head">
        <a class="back" routerLink="/verse/news">← {{ 'news.patch.board.back' | translate }}</a>
        <h1>{{ 'news.patch.board.title' | translate }}</h1>
        <p class="sub">{{ 'news.patch.board.sub' | translate }}</p>
      </header>
      }

      @if (!svc.feed() && svc.error(); as err) {
        <div class="sc-card err" role="alert">
          <span><strong>{{ 'news.errorTitle' | translate }}:</strong> {{ err | translate }}</span>
          <button type="button" class="retry" [disabled]="svc.loading()" (click)="retry()">{{ 'errors.retry' | translate }}</button>
        </div>
      } @else if (svc.loading() && !svc.feed()) {
        <!-- The feed takes a moment often enough to be worth a shape rather
             than a word (owner, 2026-09-05: "Die Patch notes laden manchmal").
             Three placeholders in the stack's own geometry, so the real cards
             land where the skeleton stood instead of shoving the page. -->
        <ol class="stack skeleton" aria-hidden="true">
          @for (n of [0, 1, 2]; track n) {
            <li class="row" [style.--in-delay]="n * 90 + 'ms'"><span class="card sk"></span></li>
          }
        </ol>
        <p class="loading" role="status">{{ 'news.loading' | translate }}</p>
      } @else {
        <!-- The question people arrive with, answered before the list starts
             (feedback 01df732d): a monitoring panel over search and stack.
             While a query is running both this and the all-time chart step
             aside — a search is a different question, and the reader asked for
             the answer, not for the dashboard above it (owner, 2026-09-05). -->
        @if (!searching()) {
          @if (!monitorInCard()) {
            <sc-patch-monitor [stack]="stack()" [groups]="svc.patchLines()" [now]="now()" [bare]="embedded()" />
          }

        }

        <!-- Legacy (β off) board keeps its own sticky search field. Embedded in
             the Verse page the field is gone: the shell subheader owns search,
             this block then only carries the result summary. -->
        @if (fieldShown() || searching()) {
        <div class="search" [class.active]="searching()">
          @if (fieldShown()) {
          <label class="s-label" for="patch-board-search">{{ 'news.patch.search.label' | translate }}</label>
          <div class="s-field">
            <input id="patch-board-search" type="search" class="s-input"
                   autocomplete="off" spellcheck="false"
                   [attr.placeholder]="'news.patch.search.placeholder' | translate"
                   [value]="query()"
                   (input)="onQuery($event)"
                   (keydown.escape)="clearQuery()" />
            @if (query()) {
              <button type="button" class="s-clear"
                      [attr.aria-label]="'news.patch.search.clear' | translate"
                      [scTooltip]="'news.patch.search.clear' | translate"
                      (click)="clearQuery()">×</button>
            }
          </div>
          }
          @if (searching()) {
            <p class="s-summary" role="status">
              {{ 'news.patch.find.summary' | translate:{ hits: findTotal(), patches: findGroups().length, loaded: roadmap.loadedOutlineCount(), total: noteTotal() } }}
              @if (unloadedCount() > 0) {
                <button type="button" class="s-more" (click)="loadAllNotes()" [disabled]="loadingNotes()">
                  {{ (loadingNotes() ? 'news.patch.find.loading' : 'news.patch.find.loadRest') | translate:{ n: unloadedCount() } }}
                </button>
              }
              @if (embedded()) {
                <button type="button" class="s-more" (click)="clearQuery()">{{ 'news.patch.search.clear' | translate }}</button>
              }
            </p>
          }
        </div>
        }

        @if (searching()) {
          @if (findGroups().length === 0) {
            <p class="empty">{{ 'news.patch.search.noHits' | translate }}</p>
          } @else {
            <sc-patch-find-results [groups]="findGroups()" [query]="query()" [tokens]="tokens()" />
          }
        } @else {
          <ol class="stack" [attr.aria-label]="'news.patch.stack.aria' | translate">
            @for (card of visible(); track card.line; let i = $index) {
              <li class="node" [attr.data-status]="card.status" [class.hero]="card.status === 'live'"
                  [style.--in-delay]="i * 70 + 'ms'">
                <div class="card">
                  <div class="ch" [class.has-chip]="!!chipFor(card)">
                    <a class="card-link" [routerLink]="['/verse/patches', card.line]"
                       [queryParams]="query() ? { q: query() } : null"
                       [attr.aria-label]="cardLabel(card)"></a>
                    <span class="status" [attr.data-status]="card.status">
                      {{ ('news.patch.status.' + card.status) | translate }}
                      @if (statusNote(card); as note) { <small>{{ note }}</small> }
                    </span>
                    <span class="ver">{{ card.line ? ('news.patch.line' | translate:{ version: card.line }) : ('news.patch.otherLine' | translate) }}</span>
                    <span class="sent">
                      <b>{{ sentence(card) }}</b>
                      @if (facts(card); as f) { <span class="facts">{{ f }}</span> }
                      @if (teaserPool(card).length > 0) {
                        <!-- Content preview: the line's headline items, each a
                             link into its own entry of the dossier. -->
                        <span class="teaser" (scTeaserStrip)="onTeaserBox(card.line, $event)">
                          @for (item of teaser(card); track item.id) {
                            <a class="tz" [routerLink]="['/verse/patches', card.line]"
                               [queryParams]="itemParams(item)"
                               [attr.aria-label]="'news.patch.stack.openItem' | translate:{ name: item.name }">
                              @if (item.thumbnail) {
                                <img [src]="item.thumbnail" alt="" loading="lazy" decoding="async" />
                              } @else {
                                <i aria-hidden="true"></i>
                              }
                            </a>
                          }
                          @if (teaserRest(card); as rest) {
                            <a class="tz rest" [routerLink]="['/verse/patches', card.line]"
                               [queryParams]="itemParams(firstHidden(card))"
                               [attr.aria-label]="'news.patch.stack.moreItems' | translate:{ n: rest }"
                               [scTooltip]="'news.patch.stack.moreItems' | translate:{ n: rest }"
                               scTooltipTier="label">…</a>
                          }
                        </span>
                      }
                    </span>
                    @if (chipFor(card); as ch) {
                      <span class="stb"><sc-stability-chip [data]="ch" [live]="card.status === 'live'" /></span>
                    }
                  </div>

                  @if (monitorInCard() && card === stack().next) {
                    <div class="inset">
                      <sc-patch-monitor [stack]="stack()" [groups]="svc.patchLines()" [now]="now()" [bare]="true" />
                    </div>
                    <ng-content select="[pbNext]" />
                  }

                  @if (subCount(card) > 0) {
                    <div class="subs">
                      @if (subsOpen(card)) {
                        <p class="subs-h">{{ 'news.patch.timeline.versionsOf' | translate:{ line: card.line } }}</p>
                      }
                      @if (subsOpen(card)) {
                        @for (row of shownSubs(card); track row.id) {
                          <a class="sv" [routerLink]="['/verse/patches', card.line]" [queryParams]="rowParams(row)"
                             [attr.aria-label]="row.title">
                            <span class="sl">{{ row.version }}</span>
                            <span class="svt">{{ row.title }}</span>
                            <span class="chips">
                              @if (row.stage) { <span class="tag" [attr.data-stage]="row.stage">{{ ('news.patch.stage.' + row.stage) | translate }}</span> }
                              @if (row.hotfix) { <span class="tag hf">{{ 'news.patch.hotfix' | translate }}</span> }
                            </span>
                            <span class="svs">
                              @if (rowChip(row, card); as rc) {
                                <sc-stability-chip [data]="rc" [linked]="false" />
                              } @else {
                                <em>{{ 'news.patch.stability.meter.early' | translate }}</em>
                              }
                            </span>
                            <time class="svw">{{ relTime(row.publishedAt) }}</time>
                          </a>
                        }
                        @if (olderSubCount(card) > 0) {
                          <button type="button" class="more" [attr.aria-expanded]="moreOpen(card)" (click)="toggleMore(card.line)">
                            {{ (moreOpen(card) ? 'news.patch.timeline.lessBuilds' : 'news.patch.timeline.moreBuilds') | translate:{ n: olderSubCount(card) } }}
                          </button>
                        }
                      }
                      @if (card.status !== 'next' && card.status !== 'live') {
                        <button type="button" class="more first" [attr.aria-expanded]="subsOpen(card)" (click)="toggleSubs(card.line)">
                          {{ (subsOpen(card) ? 'news.patch.timeline.hideVersions' : 'news.patch.timeline.showVersions') | translate:{ n: subCount(card) } }}
                        </button>
                      }
                    </div>
                  }
                </div>
              </li>
            }
            @if (stack().older.length > 0) {
              <li class="node fold">
                <button type="button" class="fold-btn" [attr.aria-expanded]="olderOpen()" (click)="toggleOlder()">
                  <span class="caret" aria-hidden="true">›</span>
                  {{ (olderOpen() ? 'news.patch.stack.olderHide' : 'news.patch.stack.older') | translate:{ n: stack().older.length, lines: olderLines() } }}
                </button>
              </li>
            }
          </ol>
        }
      }
    </section>

    <!-- The dossier: /verse/patches/:line renders here, over the board. -->
    <router-outlet />
  `,
  styles: [`
    :host { display: block; }
    .board { display: flex; flex-direction: column; gap: 14px; }
    .head { padding-left: 6px; }
    .back {
      display: inline-block; margin-bottom: 10px; min-height: var(--sc-tap-min);
      color: var(--sc-fg-2); text-decoration: none; font-size: max(0.76rem, var(--sc-fs-floor));
    }
    .back:hover { color: var(--sc-accent); }
    .back:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    h1 { margin: 0; }
    .sub { margin: 4px 0 0; color: var(--sc-fg-2); }
    .loading, .err, .empty { padding: 16px; margin: 0; }
    .skeleton .card {
      display: block; min-height: 128px;
      background: linear-gradient(100deg, var(--sc-bg-1) 30%, color-mix(in srgb, var(--sc-fg-2) 12%, var(--sc-bg-1)) 50%, var(--sc-bg-1) 70%);
      background-size: 240% 100%; animation: pb-shimmer 1.5s linear infinite;
    }
    .skeleton .row:nth-child(2) .card { min-height: 132px; }
    @keyframes pb-shimmer { from { background-position: 140% 0; } to { background-position: -40% 0; } }
    @media (prefers-reduced-motion: reduce) { .skeleton .card, .row { animation: none; } }
    .err { color: var(--sc-danger); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .err .retry { margin-left: auto; padding: 6px 14px; border-radius: 8px; background: transparent; border: 1px solid var(--sc-danger); color: var(--sc-danger); cursor: pointer; font-family: inherit; }
    .err .retry:hover:not(:disabled) { background: color-mix(in srgb, var(--sc-danger) 12%, transparent); }
    .err .retry:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .err .retry:disabled { opacity: 0.5; cursor: default; }
    .empty { color: var(--sc-fg-2); }

    /* Sticky, because the field IS the page while a query runs: the results
       below it can be hundreds of lines and scrolling back up to correct a
       typo should not be a journey (owner, 2026-09-05). The backdrop is
       opaque enough that result cards passing underneath stay unreadable
       rather than showing through as noise. */
    .search {
      position: sticky; top: 0; z-index: 5;
      display: flex; flex-direction: column; gap: 5px;
      padding: 8px 0 10px; margin-top: -8px;
      background: linear-gradient(180deg, color-mix(in srgb, var(--sc-bg-0) 62%, transparent) 78%, transparent);
      -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); /* idle: a soft veil, not a hard slab over the scene */
    }
    .search.active {
      background: color-mix(in srgb, var(--sc-bg-0) 96%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--sc-accent) 30%, transparent);
    }
    .s-label { font-size: max(0.7rem, var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); }
    .s-field { position: relative; display: flex; }
    .s-input {
      flex: 1 1 auto; min-height: var(--sc-tap-min); padding: 10px 40px 10px 12px;
      border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-0);
      color: var(--sc-fg-0); font: inherit; font-size: max(0.9rem, var(--sc-fs-input));
    }
    .s-input::placeholder { color: var(--sc-fg-2); }
    .s-input:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .s-input::-webkit-search-cancel-button { display: none; }
    .s-clear {
      position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
      min-width: var(--sc-tap-min); min-height: var(--sc-tap-min);
      border: 0; background: transparent; color: var(--sc-fg-2); font-size: 1.2rem; cursor: pointer;
    }
    .s-clear:hover { color: var(--sc-fg-0); }
    .s-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; margin: 0; font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .s-more {
      display: inline-flex; align-items: center; min-height: var(--sc-tap-min);
      padding: 2px 10px; border-radius: 999px; border: 1px solid var(--sc-border);
      background: transparent; color: var(--sc-fg-1); font: inherit;
      font-size: max(0.7rem, var(--sc-fs-floor)); cursor: pointer;
    }
    .s-more:hover { border-color: var(--sc-accent); color: var(--sc-fg-0); }
    .s-more:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .s-more:disabled { opacity: 0.6; cursor: default; }

    /* The timeline: stability gutter, one rail, patch cards (future → past).
       Cards are translucent so the scene behind the subpage shows through. */
    .stack { list-style: none; margin: 0; padding: 0 0 0 36px; position: relative; display: flex; flex-direction: column; gap: 14px; }
    .stack.skeleton { padding-left: 24px; }
    .stack::before {
      content: ''; position: absolute; left: 16px; top: 14px; bottom: 14px; width: 2px; border-radius: 2px;
      background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 55%, transparent), var(--sc-success) 45%, color-mix(in srgb, var(--sc-fg-2) 35%, transparent));
    }
    .stack.skeleton::before { left: 9px; }
    .node, .row { position: relative; animation: pb-in 0.46s cubic-bezier(0.22, 0.9, 0.3, 1) both; animation-delay: var(--in-delay, 0ms); }
    @keyframes pb-in { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
    .node::before, .row::before {
      content: ''; position: absolute; left: -26px; top: 30px; width: 10px; height: 10px; border-radius: 50%;
      background: var(--sc-fg-2); border: 2px solid var(--sc-bg-0); z-index: 1;
    }
    .row::before { left: -20px; top: 50%; transform: translateY(-50%); }
    .node[data-status='live']::before { width: 14px; height: 14px; left: -28px; top: 28px; background: var(--sc-success); box-shadow: var(--sc-glow); }
    .node[data-status='next']::before, .node[data-status='ptu']::before, .node[data-status='evocati']::before { background: var(--sc-accent); }
    .ch.has-chip { grid-template-columns: 116px 150px minmax(0, 1fr) auto; }
    .stb { position: relative; z-index: 2; display: inline-flex; justify-content: flex-end; }

    .card {
      position: relative; overflow: hidden;
      border: 1px solid color-mix(in srgb, var(--sc-accent) 20%, var(--sc-border)); border-radius: 8px;
      background: color-mix(in srgb, var(--sc-bg-1) 68%, transparent);
      color: var(--sc-fg-0);
    }
    .skeleton .card { border-radius: 8px; }
    .node[data-status='live'] .card {
      border-color: color-mix(in srgb, var(--sc-success) 55%, var(--sc-border));
      background: linear-gradient(135deg, color-mix(in srgb, var(--sc-success) 10%, transparent), color-mix(in srgb, var(--sc-bg-1) 42%, transparent) 60%);
    }
    .node[data-status='next'] .card, .node[data-status='ptu'] .card, .node[data-status='evocati'] .card {
      border-color: color-mix(in srgb, var(--sc-accent) 45%, var(--sc-border));
      background: linear-gradient(135deg, color-mix(in srgb, var(--sc-accent) 10%, transparent), color-mix(in srgb, var(--sc-bg-1) 42%, transparent) 60%);
    }
    .node[data-status='superseded'] .card, .node[data-status='other'] .card { opacity: 0.86; }
    .card:hover { border-color: var(--sc-accent); }

    /* One geometry for every card head: stage word, version, sentence + preview. */
    .ch {
      position: relative; display: grid; grid-template-columns: 116px 150px minmax(0, 1fr);
      align-items: center; gap: 10px 18px; padding: 14px 16px;
    }
    .node[data-status='live'] .ch { padding-block: 20px; }
    .card-link { position: absolute; inset: 0; border-radius: 8px; }
    .card:has(.card-link:focus-visible) { border-color: var(--sc-accent); }
    .card-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }

    /* Stage = a FILLED word. Stability lives in the gutter as a bar meter. */
    .status {
      display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
      width: 100%; padding: 5px 8px; border-radius: 8px; justify-self: start;
      font-family: var(--sc-font-display); font-size: max(0.68rem, var(--sc-fs-floor));
      letter-spacing: 0.12em; text-transform: uppercase; font-weight: 600; text-align: center;
    }
    .status small { font-family: var(--sc-font-body); font-weight: 400; letter-spacing: 0; text-transform: none; font-size: max(0.64rem, var(--sc-fs-floor)); opacity: 0.85; white-space: nowrap; }
    .status[data-status='live'] { color: var(--sc-bg-0); background: var(--sc-success); box-shadow: 0 0 18px color-mix(in srgb, var(--sc-success) 35%, transparent); }
    .status[data-status='next'], .status[data-status='ptu'] { color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 20%, transparent); }
    .status[data-status='evocati'] { color: var(--sc-fg-1); background: color-mix(in srgb, var(--sc-fg-1) 16%, transparent); }
    .status[data-status='superseded'], .status[data-status='other'] { color: var(--sc-fg-2); background: color-mix(in srgb, var(--sc-fg-2) 16%, transparent); }

    .ver { font-family: var(--sc-font-display); font-size: 1.15rem; font-weight: 600; letter-spacing: 0.02em; }
    .node[data-status='live'] .ver { font-size: 2rem; }
    .node[data-status='next'] .ver, .node[data-status='ptu'] .ver, .node[data-status='evocati'] .ver { font-size: 1.5rem; }
    .sent { display: flex; flex-direction: column; gap: 4px; min-width: 0; font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .sent b { color: var(--sc-fg-0); font-weight: 500; }
    .node[data-status='live'] .sent { font-size: max(0.84rem, var(--sc-fs-floor)); }

    /* Headline items of the patch, two rows at most (geometry read back by TeaserStripDirective). */
    .teaser {
      --tz-w: 96px; --tz-h: 60px; --tz-rest: 40px; --tz-gap: 6px; --tz-rows: 2;
      display: flex; align-items: center; align-content: flex-start;
      gap: var(--tz-gap); margin-top: 4px; flex-wrap: wrap; min-width: 0;
      max-height: calc(var(--tz-rows) * var(--tz-h) + (var(--tz-rows) - 1) * var(--tz-gap));
      overflow: hidden;
    }
    .teaser .tz {
      position: relative; z-index: 1; display: block; flex: none;
      width: var(--tz-w); height: var(--tz-h); border-radius: 8px; overflow: hidden;
      border: 1px solid color-mix(in srgb, var(--sc-accent) 35%, transparent); background: var(--sc-bg-2);
    }
    .teaser .tz img, .teaser .tz i { display: block; width: 100%; height: 100%; object-fit: cover; }
    .teaser .tz:hover { border-color: var(--sc-accent); box-shadow: 0 0 10px -2px var(--sc-accent); }
    .teaser .tz:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .teaser .rest {
      width: var(--tz-rest); display: flex; align-items: center; justify-content: center;
      border-style: dashed; background: transparent; color: var(--sc-fg-2); text-decoration: none;
      font-size: max(1rem, var(--sc-fs-floor)); line-height: 1;
    }
    .teaser .rest:hover { color: var(--sc-fg-0); }

    /* The monitor sits inside the next card, without a box of its own. */
    .inset { padding: 0 16px 14px 16px; border-top: 1px solid color-mix(in srgb, var(--sc-accent) 12%, transparent); padding-top: 12px; }

    /* Sub-versions: nested under their main version on a connecting rail. */
    .subs { position: relative; margin: 0 16px 14px 150px; padding-left: 16px; }
    .subs::before { content: ''; position: absolute; left: 0; top: -4px; bottom: 14px; width: 2px; border-radius: 2px; background: color-mix(in srgb, var(--sc-accent) 35%, transparent); }
    .subs-h { margin: 0 0 4px; padding-left: 10px; font-size: max(0.68rem, var(--sc-fs-floor)); letter-spacing: 0.16em; text-transform: uppercase; color: var(--sc-fg-2); }
    .sv {
      position: relative; display: grid; grid-template-columns: 62px minmax(0, 1fr) auto 124px 88px; gap: 10px; align-items: center;
      padding: 7px 10px; border-radius: 8px; min-height: var(--sc-tap-min);
      font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-1); text-decoration: none;
    }
    .sv::before { content: ''; position: absolute; left: -16px; top: 50%; width: 14px; height: 2px; background: color-mix(in srgb, var(--sc-accent) 35%, transparent); }
    .sv:hover { background: color-mix(in srgb, var(--sc-accent) 8%, transparent); color: var(--sc-fg-0); }
    .sv:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
    .sl { font-family: var(--sc-font-display); font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-0); }
    .svt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chips { display: inline-flex; gap: 6px; }
    .tag {
      display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; white-space: nowrap;
      font-size: max(0.64rem, var(--sc-fs-floor)); font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase;
      color: var(--sc-fg-1); background: color-mix(in srgb, var(--sc-fg-2) 18%, transparent);
    }
    .tag[data-stage='live'] { color: var(--sc-bg-0); background: var(--sc-success); }
    .tag[data-stage='ptu'] { color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 20%, transparent); }
    .tag.hf { color: var(--sc-fg-1); background: color-mix(in srgb, var(--sc-fg-2) 26%, transparent); }
    .svs em { font-style: normal; color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); }
    .svw { color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); text-align: right; white-space: nowrap; }
    .more {
      display: inline-flex; align-items: center; min-height: var(--sc-tap-min); margin: 2px 0 0 10px; padding: 0 10px;
      border: 0; border-radius: 8px; background: transparent; color: var(--sc-fg-2); font: inherit; font-size: max(0.76rem, var(--sc-fs-floor)); cursor: pointer;
    }
    .more:hover { color: var(--sc-accent); }
    .more:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .more.first { margin-left: 0; }

    .fold::before { width: 8px; height: 8px; left: -23px; top: 50%; transform: translateY(-50%); opacity: 0.6; }
    .fold-btn {
      display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--sc-tap-min);
      padding: 10px 16px; border: 1px dashed color-mix(in srgb, var(--sc-fg-2) 40%, transparent); border-radius: 8px;
      background: transparent; color: var(--sc-fg-2); font: inherit; font-size: max(0.76rem, var(--sc-fs-floor));
      text-align: left; cursor: pointer;
    }
    .fold-btn:hover { color: var(--sc-fg-0); border-color: var(--sc-accent); }
    .fold-btn:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .fold-btn .caret { color: var(--sc-accent); transition: transform .16s ease; }
    .fold-btn[aria-expanded='true'] .caret { transform: rotate(90deg); }

    @media (prefers-reduced-motion: reduce) {
      .node, .row { animation: pb-fade 0.3s ease both; animation-delay: 0ms; }
      @keyframes pb-fade { from { opacity: 0; } to { opacity: 1; } }
    }
    @media (max-width: 760px) {
      /* The gutter folds into the flow: meter above the card, rail at the edge. */
      .stack { padding-left: 18px; gap: 12px; }
      .stack::before { left: 5px; }
      .node::before { left: -17px; top: 14px; }
      .node[data-status='live']::before { left: -19px; top: 12px; }
      .fold::before { left: -16px; }
      .ch.has-chip { grid-template-columns: 104px minmax(0, 1fr); }
      .stb { grid-column: 1 / -1; justify-content: flex-start; }
      .ch { grid-template-columns: 104px minmax(0, 1fr); gap: 8px 10px; padding: 12px; }
      .sent { grid-column: 1 / -1; }
      .teaser { --tz-w: 84px; --tz-h: 52px; --tz-rest: 34px; }
      .node[data-status='live'] .ver { font-size: 1.6rem; }
      .subs { margin: 0 12px 12px 12px; }
      .sv { grid-template-columns: 56px minmax(0, 1fr) auto; }
      .sv .svs, .sv .svw { grid-column: 2 / -1; text-align: left; }
      .sv .svs { display: block; }
    }
  `],
})
export class PatchBoardComponent implements OnInit, OnDestroy {
  /** Inside the Verse hub: the Verse subheader owns crumbs and title. */
  readonly embedded = input(false);
  /**
   * The text of the shell subheader search, when the host page can read it.
   * An embedded board has no search field of its own; this input (and the
   * `?q=` route parameter) is its only way in.
   */
  readonly searchQuery = input('');
  /**
   * Whether the shell subheader owns search. False (shell β off) keeps the
   * board's own field even when embedded — otherwise the page has no search.
   */
  readonly barSearch = input(true);
  /** The board renders its own search field. */
  protected readonly fieldShown = computed(() => !this.embedded() || !this.barSearch());
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly svc = inject(NewsService);

  /** The feed error card's retry — the service's own refresh. */
  retry(): void {
    void this.svc.refresh();
  }
  readonly roadmap = inject(RoadmapService);
  readonly stability = inject(PatchStabilityService);
  private readonly t = inject(TranslateService);
  private readonly locale = inject(LocaleService);

  readonly query = signal('');
  readonly tokens = computed(() => tokenizeQuery(this.query()));
  readonly olderOpen = signal(false);

  readonly stack = computed(() => buildPatchStack(this.svc.patchLines(), this.roadmap.roadmap()));
  readonly forecast = computed(() => computePatchForecast(this.svc.patchLines()));

  /** True once the reader has typed something the search can act on. */
  readonly searching = computed(() => this.tokens().length > 0);

  /** Cards on screen: three by default, older ones when unfolded. */
  readonly visible = computed<StackCard[]>(() => {
    const s = this.stack();
    const top = [s.next, s.live, s.last].filter((c): c is StackCard => c !== null);
    return this.olderOpen() ? [...top, ...s.older] : top;
  });

  /**
   * The search result: the matching CONTENT, grouped by patch.
   *
   * The board used to answer a query with its own cards plus a hit count, so
   * finding something still cost a click into the dossier and a second search
   * there. Now the answer is the roadmap items and note bullets themselves —
   * `patch-find` builds them, `sc-patch-find-results` renders them (owner,
   * 2026-09-05). Reading `roadmap.outlines()` here is what makes the list grow
   * as notes stream in.
   */
  readonly findGroups = computed<FindGroup[]>(() => {
    if (!this.searching()) return [];
    const outlines = this.roadmap.outlines();
    return findInStack(stackCards(this.stack()), (slug) => outlines.get(slug) ?? null, this.tokens());
  });

  readonly findTotal = computed(() => findTotal(this.findGroups()));

  /** Every note slug of every line in the stack — what a full search covers. */
  private readonly allSlugs = computed<string[]>(() => {
    const out: string[] = [];
    for (const card of stackCards(this.stack())) {
      for (const entry of card.group?.entries ?? []) {
        const slug = threadSlugOf(entry.item.url);
        if (slug && !out.includes(slug)) out.push(slug);
      }
    }
    return out;
  });

  readonly noteTotal = computed(() => this.allSlugs().length);
  /**
   * Notes the search has not seen yet. `hasOutline` is the only honest test:
   * a note that came back empty is searched, not pending, and must not keep
   * offering a button that would fetch nothing.
   */
  readonly unloadedCount = computed(() => {
    this.roadmap.outlines();
    this.roadmap.pending();
    return this.allSlugs().filter((slug) => !this.roadmap.hasOutline(slug) && !this.roadmap.isMissing(slug)).length;
  });
  readonly loadingNotes = computed(() => this.roadmap.pending().size > 0);


  /** The next card carries the monitor (and the host's projected pre-flight) inside it. */
  readonly monitorInCard = computed(() => this.stack().next !== null && !this.searching());

  private readonly subMap = computed(() => {
    const map = new Map<string, SubVersionRow[]>();
    for (const card of stackCards(this.stack())) map.set(card.line, subVersionRows(card, this.verdictFor(card)));
    return map;
  });
  private readonly toggledSubs = signal<ReadonlySet<string>>(new Set());
  private readonly moreSubs = signal<ReadonlySet<string>>(new Set());

  subCount(card: StackCard): number {
    return this.subMap().get(card.line)?.length ?? 0;
  }
  /** Rows of a line open by default while it is the next/live one; the rest sits behind a button. */
  subsOpen(card: StackCard): boolean {
    const byDefault = card.status === 'next' || card.status === 'ptu' || card.status === 'evocati' || card.status === 'live';
    return byDefault !== this.toggledSubs().has(card.line);
  }
  shownSubs(card: StackCard): SubVersionRow[] {
    const rows = this.subMap().get(card.line) ?? [];
    return this.moreSubs().has(card.line) ? rows : rows.filter((r) => !r.older);
  }
  olderSubCount(card: StackCard): number {
    return (this.subMap().get(card.line) ?? []).filter((r) => r.older).length;
  }
  moreOpen(card: StackCard): boolean {
    return this.moreSubs().has(card.line);
  }
  toggleSubs(line: string): void {
    this.toggledSubs.update((s) => toggled(s, line));
  }
  toggleMore(line: string): void {
    this.moreSubs.update((s) => toggled(s, line));
  }
  relTime(iso: string): string {
    return relativeTime(iso, this.now(), (k, p) => this.t.instant(k, p));
  }
  /** Chip of a card: LIVE and finished lines only — a patch still in a test ring has no number to report. */
  chipFor(card: StackCard): StabilityChipData | null {
    const v = this.verdictFor(card);
    if (!v) return null;
    const prev = this.stability.previousOf(card.line);
    return chipFromVerdict(v, { previous: prev?.percent ?? null, previousLabel: prev?.line ?? null, finished: card.status === 'superseded' });
  }
  /** Chip of one version row of a LIVE line (null while the build has no number). */
  rowChip(row: SubVersionRow, card: StackCard): StabilityChipData | null {
    if (row.stability === null) return null;
    return { line: card.line, percent: row.stability, early: false, finished: card.status === 'superseded', previous: null, previousLabel: null };
  }

  readonly olderLines = computed(() => this.stack().older.map((c) => c.line || '…').join(' · '));

  readonly now = signal(Date.now());
  private readonly clockTimer = setInterval(() => this.now.set(Date.now()), 30_000);

  /** The roadmap is what names the "next" card, so it belongs to the board now. */
  private readonly loadRoadmapOnce = effect(() => {
    void this.roadmap.loadRoadmap();
  });

  /** The all-time chart needs its own tables; quiet-fail like everything else here. */
  private readonly loadStabilityOnce = effect(() => {
    void this.stability.load();
  });

  /**
   * Seed the newest note of each open card — the build in testing, the live
   * one and the one it replaced — so the search can see their bullet points
   * from the first keystroke. Same trade-off as before: a handful of outlines,
   * one request, and the summary line says how many of the history's notes
   * that actually covers, with a button for the rest.
   */
  private readonly seedOutlines = effect(() => {
    const s = this.stack();
    const slugs = [s.next, s.live, s.last]
      .filter((c): c is StackCard => c !== null && c.group !== null)
      .map((c) => threadSlugOf(c.group!.entries[0]?.item.url ?? ''))
      .filter(Boolean);
    if (slugs.length > 0) untracked(() => this.roadmap.requestOutlines(slugs));
  });

  /** `?q=` and the host's search input drive the query of an embedded board. */
  private readonly externalQuery = effect(() => {
    const ext = this.searchQuery();
    const fromUrl = this.route?.snapshot.queryParamMap.get('q') ?? '';
    if (this.embedded() && this.barSearch()) untracked(() => this.query.set(ext || fromUrl));
  });

  ngOnInit(): void {
    void this.svc.refresh();
    this.svc.startPolling();
  }

  ngOnDestroy(): void {
    this.svc.stopPolling();
    clearInterval(this.clockTimer);
  }

  onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }
  clearQuery(): void {
    this.query.set('');
  }
  toggleOlder(): void {
    this.olderOpen.update((v) => !v);
  }

  /**
   * The stability verdict for a card's corner badge — only for lines that
   * actually reached players. A patch still in a test ring has no stability to
   * report (nobody is living in it yet), and the badge component hides itself
   * for lines the sampler has no verdict on.
   */
  verdictFor(card: StackCard): StabilityVerdict | null {
    if (!card.line || card.liveAt === null) return null;
    return this.stability.verdictFor(card.line);
  }

  /** Pull in every note of the stack so the search covers the whole history. */
  loadAllNotes(): void {
    this.roadmap.requestOutlines(this.allSlugs());
  }

  /** The small word after the status: "seit 8 Tagen", "Q3 2026", "durch 4.10". */
  statusNote(card: StackCard): string {
    switch (card.status) {
      case 'live':
        return card.liveAt ? this.t.instant('news.patch.stack.sinceDays', { n: this.daysSince(card.liveAt) }) : '';
      case 'next':
        return card.release?.quarter ?? '';
      case 'ptu':
      case 'evocati':
        return card.firstTestAt ? this.t.instant('news.patch.stack.sinceDays', { n: this.daysSince(card.firstTestAt) }) : '';
      case 'superseded':
        return card.supersededAt ? this.t.instant('news.patch.stack.replaced', { date: this.date(card.supersededAt) }) : '';
      default:
        return '';
    }
  }

  /** The one bold statement per card. */
  sentence(card: StackCard): string {
    switch (card.status) {
      case 'live':
        return card.liveAt ? this.t.instant('news.patch.stack.liveSince', { date: this.date(card.liveAt) }) : '';
      case 'next': {
        const ptu = this.forecast().find((r) => r.key === 'ptu');
        return ptu
          ? this.t.instant('news.patch.stack.ptuExpected', { when: this.until(Date.parse(ptu.at)) })
          : this.t.instant('news.patch.stack.noBuild');
      }
      case 'ptu':
      case 'evocati':
        return this.t.instant('news.patch.stack.inRing', {
          ring: this.t.instant('news.patch.stage.' + card.status),
          n: card.waveCount,
          ago: card.group ? relativeTime(card.group.latestAt, this.now(), (k, p) => this.t.instant(k, p)) : '',
        });
      case 'superseded':
        return card.liveAt
          ? this.t.instant('news.patch.stack.liveSpan', { from: this.date(card.liveAt), to: card.supersededAt ? this.date(card.supersededAt) : '' })
          : this.t.instant('news.patch.stack.neverLive');
      default:
        return this.t.instant('news.patch.otherLine');
    }
  }

  /** The quiet second line: hotfixes, the next-Live estimate, planned items. */
  facts(card: StackCard): string {
    const parts: string[] = [];
    if (card.hotfixCount > 0) {
      parts.push(
        card.hotfixCount === 1
          ? this.t.instant('news.patch.stack.hotfixOne', { date: card.lastHotfixAt ? this.date(card.lastHotfixAt) : '' })
          : this.t.instant('news.patch.stack.hotfixes', { n: card.hotfixCount, date: card.lastHotfixAt ? this.date(card.lastHotfixAt) : '' }),
      );
    }
    if (card.status === 'live') {
      const live = this.forecast().find((r) => r.key === 'live');
      if (live) parts.push(this.t.instant('news.patch.stack.nextLive', { when: this.until(Date.parse(live.at)) }));
    }
    return parts.join(' · ');
  }

  /**
   * The accessible name of the stretched card link.
   *
   * A wrapping anchor took its name from the card's own text; a stretched one
   * is empty and has to be told. "Dossier zu Alpha 4.11 öffnen" — the version
   * is what the reader is choosing between, everything else on the card is
   * detail they can read for themselves.
   */
  cardLabel(card: StackCard): string {
    const name = card.line
      ? this.t.instant('news.patch.line', { version: card.line })
      : this.t.instant('news.patch.otherLine');
    return this.t.instant('news.patch.stack.openDossier', { name });
  }

  /**
   * Measured geometry per row, keyed by patch line.
   *
   * Per ROW, not per board: the cards differ in what else sits beside the
   * strip (a stability badge, a longer version number), so the width they
   * leave it is not the same number — and a shared one would be wrong on
   * whichever row was not measured.
   */
  private readonly teaserBoxes = signal<ReadonlyMap<string, TeaserBox>>(new Map());

  onTeaserBox(line: string, box: TeaserBox): void {
    const current = this.teaserBoxes().get(line);
    if (current && current.width === box.width && current.item === box.item && current.gap === box.gap && current.rest === box.rest) return;
    this.teaserBoxes.update((map) => new Map(map).set(line, box));
  }

  /**
   * Every roadmap item of an upcoming patch, the ones with a picture first —
   * "die sind ja die spannenden" (feedback fdaad6b7). The itemless ones keep
   * their place in the strip as placeholders rather than vanishing, so the
   * count under the "…" is the release's real count.
   */
  teaserPool(card: StackCard): readonly RoadmapCard[] {
    const cards = card.release?.cards ?? [];
    if (cards.length === 0) return cards;
    const withImage = cards.filter((c) => c.thumbnail);
    if (withImage.length === 0 || withImage.length === cards.length) return cards;
    return [...withImage, ...cards.filter((c) => !c.thumbnail)];
  }

  private fit(card: StackCard): TeaserFit {
    return teaserFit(this.teaserPool(card).length, this.teaserBoxes().get(card.line) ?? TEASER_BOX);
  }

  /** The thumbnails this row has room for. */
  teaser(card: StackCard): readonly RoadmapCard[] {
    return this.teaserPool(card).slice(0, this.fit(card).visible);
  }
  /** How many roadmap items did not fit — 0 when everything is on the strip. */
  teaserRest(card: StackCard): number {
    return this.fit(card).rest;
  }
  /** Where the "…" leads: the first item the strip could not show. */
  firstHidden(card: StackCard): RoadmapCard | null {
    const pool = this.teaserPool(card);
    return pool[this.fit(card).visible] ?? pool[pool.length - 1] ?? null;
  }
  /**
   * A version row opens the dossier on THAT note (`?note=<id>`, feedback #317:
   * "wenn ich auf Patch 4.10.3 klicke, will ich auch zu den Änderungen zu
   * 4.10.3 kommen") — not on the line's main release notes.
   */
  rowParams(row: SubVersionRow): Record<string, string> {
    const q = this.query();
    return q ? { note: row.id, q } : { note: row.id };
  }

  /** A link into ONE roadmap entry of the dossier, carrying the board's query along. */
  itemParams(item: RoadmapCard | null): Record<string, string> {
    const params: Record<string, string> = item ? { focus: item.id } : {};
    const q = this.query();
    return q ? { ...params, q } : params;
  }

  private daysSince(ms: number): number {
    return Math.max(0, Math.floor((this.now() - ms) / DAY_MS));
  }

  private date(ms: number): string {
    try {
      return new Intl.DateTimeFormat(this.locale.intlLocale(), { day: 'numeric', month: 'short' }).format(ms);
    } catch {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }

  /** "in ~6 Wochen" / "2 Wo. überfällig" — the forecast grammar the app already speaks. */
  private until(atMs: number): string {
    const days = Math.round((atMs - this.now()) / DAY_MS);
    if (days === 0) return this.t.instant('news.patch.forecast.today');
    const overdue = days < 0;
    const n = Math.abs(days);
    if (n < 14) return this.t.instant(overdue ? 'news.patch.forecast.overdueDays' : 'news.patch.forecast.inDays', { n });
    const weeks = Math.round(n / 7);
    return this.t.instant(overdue ? 'news.patch.forecast.overdueWeeks' : 'news.patch.forecast.inWeeks', { n: weeks });
  }
}

function toggled(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
}
