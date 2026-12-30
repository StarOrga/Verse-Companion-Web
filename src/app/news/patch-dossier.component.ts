import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  AfterViewInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { releaseLabel } from '../core/patch-label';
import { AuthService } from '../auth/auth.service';
import { onScrollTick } from '../core/scroll-tick';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import { LocaleService } from '../core/locale/locale.service';
import { isPlainLeftClick } from '../core/modified-click.util';
import { OverlayOriginService } from '../shared/overlay-frame/overlay-origin.service';
import { NewsService } from './news.service';
import { PatchCycleComponent } from './patch-cycle.component';
import { PatchEntryRowComponent } from './patch-entry-row.component';
import { matchNotesToCards } from './patch-match';
import { PatchNoteDetailComponent } from './patch-note-detail.component';
import { groupWaves, type PatchNoteEntry, type PatchWaveGroup } from './patch-notes';
import { filterSections, outlineMatchCount, outlineSections } from './patch-outline';
import { GENERAL_PREP_KEYS, extractFixed, extractImages, extractPrep } from './patch-prep';
import { PatchStabilityService } from './patch-stability.service';
import { HighlightSegment, fuzzyTokens, highlightSegments, matchesFuzzy, tokenizeQuery } from './patch-search';
import { stackCardFor, type StackCard } from './patch-stack';
import { StabilityChipComponent, chipFromVerdict } from './stability-chip.component';
import { StabilityLongComponent } from './stability-long.component';
import { BuildVerdictComponent } from './build-verdict.component';
import { CommunityVerdictComponent } from './community-verdict.component';
import { ChannelBuildVotesService } from './channel-build-votes.service';
import { groupCardsByCategory, roadmapCardUrl, type RoadmapCard } from './roadmap';
import { RoadmapService, threadSlugOf } from './roadmap.service';
import { relativeTime } from './relative-time';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ShareButtonComponent } from '../shared/share-button/share-button.component';
import { SectionRailComponent, SectionRailGo, SectionRailItem } from '../shared/section-rail/section-rail.component';
import { translateTick } from '../shared/section-rail/translate-tick';

const SECTION_IDS = ['stabilitaet', 'community', 'urteil', 'builds', 'first', 'contents', 'fixed', 'next'] as const;
type SectionId = (typeof SECTION_IDS)[number];

/** DOM id of a section: the stability long form is the deep-link target `#stabilitaet`. */
function anchorId(id: SectionId): string {
  return id === 'stabilitaet' ? id : 'pd-' + id;
}

/** The section a URL fragment points at (`stabilitaet`, `pd-fixed`, …), or null. */
export function sectionOfFragment(fragment: string | null | undefined): SectionId | null {
  if (!fragment) return null;
  const id = fragment === 'stabilitaet' ? fragment : fragment.startsWith('pd-') ? fragment.slice(3) : '';
  return (SECTION_IDS as readonly string[]).includes(id) ? (id as SectionId) : null;
}

/**
 * One reading order for every dossier, main line and point release alike
 * (owner, 2026-11-19: "Was steckt drin, Stabilität, Community, Dein Urteil, erste
 * Schritte, wann kommt der nächste"). Stability no longer leads; the running test
 * builds (their votes) follow the verdict, the search through every note of the
 * line is the reference part at the end. Sections without data are dropped by
 * `sections()`, never shown empty.
 */
export function sectionOrder(): SectionId[] {
  return ['contents', 'stabilitaet', 'community', 'urteil', 'builds', 'first', 'next', 'fixed'];
}

/** One bullet hit inside a note, with the headings it sits under. */
interface NoteHit {
  entry: PatchNoteEntry;
  path: string;
  text: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** The reading line sits a little below the sticky hero. */
const SPY_CLEARANCE_PX = 24;

/**
 * `/verse/patches/:line` — one patch, opened (2026-09-04 rethink, design Ⓚ).
 *
 * A routed overlay over the board: own URL (deep-linkable, browser back
 * closes it), scrim behind, the board still visible. Everything the old band
 * stack showed about a patch lives here, arranged by the QUESTION the reader
 * came with, not by data source:
 *
 *   first      "Erste Schritte in diesem Patch": what the note's "Important Build
 *              Info" says is kept or wiped (only when it says something)
 *   contents   RSI's roadmap items as picture cards, with the release note's
 *              matching bullets ON the card and the unmatched ones in a line
 *              below (or, without roadmap data, the note itself)
 *   fixed      search inside this patch across its loaded notes, honest
 *              coverage, load the rest on demand, every note of the line
 *              reachable underneath
 *   next       the cycle axis (sc-patch-cycle)
 *
 * Their ORDER follows `sectionOrder()` — one order for every patch. Two of the headings read differently per status —
 * see `sectionKey()`, which feeds the TOC link AND the `<h3>` so the two can
 * never drift apart.
 *
 * The navigation is the settings page's table of contents, reused as a
 * pattern: a quiet sticky rail with a 2 px marker and scroll-spy on desktop,
 * a sticky pill row on phones. Sections a patch has no data for are simply
 * absent — no empty states anywhere.
 *
 * `line` and `q` arrive through the router (`withComponentInputBinding`); `q`
 * is the board's query, carried in so a click on a search result lands on the
 * highlighted hits without retyping — and, since `fixed` can be the last
 * section, the dossier scrolls there on open when a query came along.
 */
/** Smooth only when the user has not asked for reduced motion (the rest of the app switches to 'auto' too). */
function scrollBehavior(): ScrollBehavior {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

@Component({
  selector: 'sc-patch-dossier',
  standalone: true,
  imports: [
    TranslatePipe, RouterLink, PatchCycleComponent, PatchEntryRowComponent,
    PatchNoteDetailComponent, StabilityChipComponent, StabilityLongComponent, CommunityVerdictComponent, BuildVerdictComponent, ScPopupComponent,
    ScTooltipDirective, ShareButtonComponent, SectionRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-popup [closeBeside]="true" kind="large" [title]="title()" [eyebrow]="'news.patch.dossier.eyebrow' | translate" [backClose]="false" (closed)="onEscape()">
      <div class="panel">
        @if (card(); as c) {
          <header class="hero" [attr.data-status]="c.status">
            <div class="hero-row">
              <span class="status" [attr.data-status]="c.status">{{ ('news.patch.status.' + c.status) | translate }}</span>
              <!-- Same corner, same picture as on the board card the reader
                   just came from (owner, 2026-09-05). -->
              @if (chip(); as ch) {
                <span class="stab"><sc-stability-chip [data]="ch" size="lg" [live]="c.status === 'live'" /></span>
              }
            </div>
            @if (selectedEntry(); as sel) {
              <!-- The picked point release, framed by its main line (feedback #317). -->
              <p class="sel">
                <span class="sel-v">{{ selectedVersion() ? ('news.patch.dossier.noteOf' | translate:{ version: selectedVersion(), line: line() }) : sel.item.title }}</span>
                @if (sel.stage) { <span class="tag" [attr.data-stage]="sel.facet">{{ ('news.patch.facet.' + sel.facet) | translate }}</span> }
                <time>{{ relTime(sel.item.publishedAt) }}</time>
                <a class="src" [routerLink]="['/verse/patches', line()]" [queryParams]="closeParams()">{{ 'news.patch.dossier.wholeLine' | translate:{ line: line() } }}</a>
              </p>
            }
            <p class="state">{{ stateLine() }}
              @if (sourceUrl(); as url) {
                <a class="src" [href]="url" target="_blank" rel="noopener noreferrer">{{ 'news.patch.detail.openOnRsi' | translate }}</a>
              }
            </p>
          </header>

          <div class="body" [class.no-toc]="sections().length < 2">
            @if (sections().length >= 2) {
              <sc-section-rail class="toc" variant="inline" [items]="railItems()" [ariaLabel]="'news.patch.dossier.toc' | translate"
                               (go)="onRailGo($event)" />
            }

            <div class="col">
              @for (s of sections(); track s) { @switch (s) {
              @case ('stabilitaet') {
              <!-- ── Stabilität: the number, shown openly. ── -->
              @if (verdict(); as v) {
                <section id="stabilitaet" class="sec" [class.flash]="flash() === 'stabilitaet'">
                  <h3>{{ sectionKey('stabilitaet') | translate }}
                    <!-- A verdict is about one release: name it when it is not the patch's first one. -->
                    @if (v.release && v.release !== v.line) { <small>{{ 'news.patch.line' | translate:{ version: v.release } }}</small> }
                  </h3>
                  <sc-stability-long [verdict]="v" [live]="c.status === 'live'" [previous]="previous()" [withVote]="false" />
                </section>
              }
              }

              @case ('community') {
              <section id="pd-community" class="sec" [class.flash]="flash() === 'community'">
                <h3>{{ sectionKey('community') | translate }}</h3>
                <sc-community-verdict [line]="line()" [stability]="verdict()?.stability ?? null" part="result" />
              </section>
              }

              @case ('urteil') {
              <section id="pd-urteil" class="sec" [class.flash]="flash() === 'urteil'">
                <h3>{{ sectionKey('urteil') | translate }}</h3>
                <sc-community-verdict [line]="line()" [label]="verdict()?.release ?? null" [stability]="verdict()?.stability ?? null" part="vote" />
              </section>
              }

              @case ('builds') {
              <!-- ── Running Hotfix / PTU builds of this line: the one place they can be voted on (#885). ── -->
              <section id="pd-builds" class="sec" [class.flash]="flash() === 'builds'">
                <h3>{{ sectionKey('builds') | translate }}</h3>
                @for (b of builds(); track b.channel + ':' + b.version) {
                  <sc-build-verdict [build]="b" />
                }
              </section>
              }

              @case ('first') {
              <!-- ── First steps in THIS patch: only when the note says there is
                   something to do (a wipe, what is kept). The advice that holds
                   for every patch lives under "Wann kommt der nächste". ── -->
              @if (prep(); as p) {
                <section id="pd-first" class="sec" [class.flash]="flash() === 'first'" [class.wipe]="p.wipe">
                  <h3>{{ sectionKey('first') | translate }}
                    <small>{{ 'news.patch.prep.source' | translate }}</small>
                    @if (p.wipe) { <span class="wipe-tag">{{ 'news.patch.prep.wipe' | translate }}</span> }
                  </h3>
                  @if (p.items.length > 0) {
                    <ul class="prep">
                      @for (item of p.items; track item.label) {
                        <li [attr.data-tone]="item.tone">
                          <span class="pk-label">{{ item.label }}</span>
                          <span class="pk-value">{{ item.value }}</span>
                        </li>
                      }
                    </ul>
                  }
                  @if (p.testingFocus.length > 0) {
                    <h4>{{ 'news.patch.prep.focus' | translate }}</h4>
                    <ul class="lines">@for (l of p.testingFocus; track $index) { <li>{{ l }}</li> }</ul>
                  }
                </section>
              }
              }

              @case ('contents') {
              <!-- ── What's in it? ─────────────────────────────────────── -->
              @if (hasContents()) {
                <section id="pd-contents" class="sec" [class.flash]="flash() === 'contents'">
                  <h3>{{ sectionKey('contents') | translate }}
                    @if (shownRelease(); as r) {
                      <span class="ct">{{ r.cards.length }}</span>
                      <button type="button" class="pill-btn" [class.active]="allLong()" [attr.aria-pressed]="allLong()" (click)="toggleAllLong()">
                        {{ (allLong() ? 'news.patch.roadmap.collapseAll' : 'news.patch.roadmap.expandAll') | translate }}
                      </button>
                      @if (roadmap.roadmap()?.boardUrl; as burl) {
                        <a class="src" [href]="burl" target="_blank" rel="noopener noreferrer">{{ 'news.patch.roadmap.source' | translate }}</a>
                      }
                    }
                  </h3>
                  @if (shownRelease(); as r) {
                    @for (group of categories(); track group.category) {
                      <h4>{{ group.category || ('news.patch.roadmap.uncategorized' | translate) }} <span class="ct">{{ group.cards.length }}</span></h4>
                      <ul class="cards">
                        @for (item of group.cards; track item.id; let ci = $index) {
                          <!-- data-card is how a click on the board's teaser
                               strip finds its way back to exactly this entry
                               (?focus=id, feedback fdaad6b7). -->
                          <li class="fc" [attr.data-card]="item.id" [class.open]="isLong(item.id)" [class.noimg]="!item.thumbnail"
                              [class.flash]="flashCard() === item.id" [style.--in-delay]="ci * 45 + 'ms'">
                            <!-- The picture goes to RSI's Release View entry
                                 for exactly this card, which opens with its
                                 panel already expanded (owner, 2026-09-05).
                                 A real anchor, so middle click and "open in
                                 new tab" work; without a usable id it stays an
                                 <a> with no href, i.e. a plain picture. -->
                            @if (item.thumbnail) {
                            <a class="img"
                               [attr.href]="cardUrl(item) || null"
                               [attr.target]="cardUrl(item) ? '_blank' : null"
                               [attr.rel]="cardUrl(item) ? 'noopener noreferrer' : null"
                               [attr.aria-label]="cardUrl(item) ? ('news.patch.roadmap.openCard' | translate:{ name: item.name }) : null">
                              <img [src]="item.thumbnail" alt="" loading="lazy" decoding="async" />
                              <span class="st" [attr.data-status]="item.status">{{ ('news.patch.roadmap.status.' + item.status) | translate }}</span>
                              @if (cardUrl(item)) { <span class="go" aria-hidden="true">↗</span> }
                            </a>
                            }
                            <div class="bd">
                              @if (!item.thumbnail) {
                                <span class="st-line" [attr.data-status]="item.status">{{ ('news.patch.roadmap.status.' + item.status) | translate }}</span>
                              }
                              <span class="nm">
                                @for (seg of mark(item.name); track $index) { @if (seg.hit) { <mark>{{ seg.text }}</mark> } @else { <span>{{ seg.text }}</span> } }
                              </span>
                              @if (item.description) { <p class="short">{{ item.description }}</p> }
                              @if (isLong(item.id) && item.body) { <p class="long">{{ item.body }}</p> }
                              @if (isLong(item.id) && !item.body && !item.description) { <p class="long muted">{{ 'news.patch.roadmap.noDetail' | translate }}</p> }
                              @if (bulletsFor(item); as lines) {
                                <ul class="notes">
                                  <span class="lb">{{ 'news.patch.contents.inNotes' | translate }}</span>
                                  @for (l of lines; track $index) {
                                    <li>@for (seg of mark(l); track $index) { @if (seg.hit) { <mark>{{ seg.text }}</mark> } @else { <span>{{ seg.text }}</span> } }</li>
                                  }
                                </ul>
                              }
                              @if (item.body) {
                                <button type="button" class="more" [attr.aria-expanded]="isLong(item.id)" (click)="toggleLong(item.id)">
                                  {{ (isLong(item.id) ? 'news.patch.contents.less' : 'news.patch.contents.more') | translate }}
                                </button>
                              }
                            </div>
                          </li>
                        }
                      </ul>
                    }
                    @if (leftover().length > 0) {
                      <details class="leftover" [open]="tokens().length > 0">
                        <summary>{{ 'news.patch.contents.leftover' | translate:{ n: leftover().length } }}</summary>
                        <ul class="lines">
                          @for (l of leftover(); track $index) {
                            <li>@for (seg of mark(l); track $index) { @if (seg.hit) { <mark>{{ seg.text }}</mark> } @else { <span>{{ seg.text }}</span> } }</li>
                          }
                        </ul>
                      </details>
                    }
                  } @else if (currentEntry(); as entry) {
                    <!-- A picked note (feedback #317), or no roadmap for this line: the note itself is what it holds. -->
                    <p class="muted">{{ (selectedEntry() ? 'news.patch.contents.ofNote' : 'news.patch.contents.noRoadmap') | translate:{ title: entry.item.title } }}</p>
                    <sc-patch-note-detail [slug]="slugOf(entry)" [url]="entry.item.url" [tokens]="tokens()" />
                  }
                  @if (shownRelease() && (fixedLines().length > 0 || knownLines().length > 0)) {
                    <div class="fk">
                      @if (fixedLines().length > 0) {
                        <div class="fk-col" id="pd-fixed-list">
                          <h4>{{ 'news.patch.contents.fixedTitle' | translate }} <span class="ct">{{ fixedLines().length }}</span></h4>
                          <ul class="lines">@for (l of fixedLines().slice(0, 8); track $index) { <li>{{ l }}</li> }</ul>
                          @if (fixedLines().length > 8) {
                            <details>
                              <summary>{{ 'news.patch.contents.moreLines' | translate:{ n: fixedLines().length - 8 } }}</summary>
                              <ul class="lines">@for (l of fixedLines().slice(8); track $index) { <li>{{ l }}</li> }</ul>
                            </details>
                          }
                        </div>
                      }
                      @if (knownLines().length > 0) {
                        <div class="fk-col" id="pd-known-list">
                          <h4>{{ 'news.patch.contents.knownTitle' | translate }} <span class="ct">{{ knownLines().length }}</span></h4>
                          <ul class="lines">@for (l of knownLines(); track $index) { <li>{{ l }}</li> }</ul>
                        </div>
                      }
                    </div>
                  }
                  @if (gallery().length > 0) {
                    <h4>{{ 'news.patch.contents.gallery' | translate }} <span class="ct">{{ gallery().length }}</span></h4>
                    <ul class="gallery">
                      @for (g of gallery(); track g.url) {
                        <li><a [href]="g.url" target="_blank" rel="noopener noreferrer" [attr.aria-label]="g.name || ('news.patch.contents.gallery' | translate)"><img [src]="g.url" alt="" loading="lazy" decoding="async" /></a></li>
                      }
                    </ul>
                  }
                  @if (sourceUrl(); as url) {
                    <a class="src src-line" [href]="url" target="_blank" rel="noopener noreferrer">{{ 'news.patch.detail.openOnRsi' | translate }}</a>
                  }
                </section>
              }
              }

              @case ('fixed') {
              <!-- ── Did they fix …? (the section a carried-in query
                   scrolls to, see focusOnQuery) ───────────────────────── -->
              @if (c.group; as g) {
                <section id="pd-fixed" class="sec" [class.flash]="flash() === 'fixed'">
                  <h3>{{ sectionKey('fixed') | translate }}</h3>
                  <div class="s-field">
                    <input type="search" class="s-input" autocomplete="off" spellcheck="false"
                           [attr.aria-label]="'news.patch.fixed.placeholder' | translate"
                           [attr.placeholder]="'news.patch.fixed.placeholder' | translate"
                           [value]="query()" (input)="onQuery($event)" (keydown.escape)="clearQuery()" />
                    @if (query()) {
                      <button type="button" class="s-clear" [attr.aria-label]="'news.patch.search.clear' | translate" [scTooltip]="'news.patch.search.clear' | translate" (click)="clearQuery()">×</button>
                    }
                  </div>
                  <p class="coverage" role="status">
                    @if (tokens().length > 0) {
                      <b>{{ 'news.patch.fixed.hits' | translate:{ n: hits().length, notes: hitNotes() } }}</b>
                    }
                    <span>{{ 'news.patch.fixed.coverage' | translate:{ loaded: loadedCount(), total: g.entries.length } }}</span>
                    @if (loadedCount() < g.entries.length) {
                      <button type="button" class="pill-btn" (click)="loadAll()" [disabled]="pendingCount() > 0">
                        {{ (pendingCount() > 0 ? 'news.patch.fixed.loading' : 'news.patch.fixed.loadRest') | translate:{ n: pendingCount() } }}
                      </button>
                    }
                  </p>
                  @if (tokens().length > 0) {
                    @if (hits().length === 0) {
                      <p class="muted">{{ 'news.patch.fixed.noHits' | translate }}</p>
                    } @else {
                      <ul class="hits">
                        @for (h of hits(); track $index) {
                          <li>
                            <span class="w"><span class="tag" [attr.data-stage]="h.entry.facet">{{ ('news.patch.facet.' + h.entry.facet) | translate }}</span> {{ relTime(h.entry.item.publishedAt) }}</span>
                            <span class="c"><small>{{ h.path }}</small>
                              @for (seg of mark(h.text); track $index) { @if (seg.hit) { <mark>{{ seg.text }}</mark> } @else { <span>{{ seg.text }}</span> } }
                            </span>
                          </li>
                        }
                      </ul>
                    }
                  }
                  <!-- Every note of the line, folded: nothing is a scroll obstacle, nothing is unreachable. -->
                  <details class="all-notes" [open]="notesOpen()">
                    <summary>{{ 'news.patch.fixed.allNotes' | translate:{ n: g.entries.length } }}</summary>
                    <ul class="entries">
                      @for (wave of waves(); track wave.key) {
                        @if (wave.folded) {
                          <li class="wave">
                            <details [open]="tokens().length > 0">
                              <summary>
                                <span>{{ 'news.patch.waves.title' | translate:{ count: wave.entries.length } }}</span>
                                <span class="tag" [attr.data-stage]="wave.facet">{{ ('news.patch.facet.' + wave.facet) | translate }}</span>
                                <time>{{ relTime(wave.entries[0].item.publishedAt) }}</time>
                              </summary>
                              <ul class="entries">
                                @for (entry of wave.entries; track entry.item.id) {
                                  <li><sc-patch-entry-row [entry]="entry" [when]="relTime(entry.item.publishedAt)" [tokens]="tokens()" [open]="isOpen(entry)" [compact]="true" (toggled)="toggleEntry($event)" /></li>
                                }
                              </ul>
                            </details>
                          </li>
                        } @else {
                          @for (entry of wave.entries; track entry.item.id) {
                            <li><sc-patch-entry-row [entry]="entry" [when]="relTime(entry.item.publishedAt)" [tokens]="tokens()" [open]="isOpen(entry)" (toggled)="toggleEntry($event)" /></li>
                          }
                        }
                      }
                    </ul>
                  </details>
                </section>
              }
              }

              @case ('next') {
              <!-- ── When is the next one? / not out yet: when does THIS
                   one land? / superseded: what came next? (sectionKey) ─── -->
              @if (hasCycle()) {
                <section id="pd-next" class="sec" [class.flash]="flash() === 'next'">
                  <h3>{{ sectionKey('next') | translate }}</h3>
                  <sc-patch-cycle [card]="c" [groups]="svc.patchLines()" [now]="now()" />
                  <h4>{{ 'news.patch.prep.nextTitle' | translate }}</h4>
                  <ul class="lines">
                    @for (key of generalKeys; track key) {
                      <li>{{ ('news.patch.prep.generalItem.' + key) | translate }}</li>
                    }
                  </ul>
                </section>
              }
              }
              } }
              <!-- Empty room at the bottom, so the LAST section can still be
                   scrolled to the top of the panel when its heading is picked
                   from the table of contents (owner, 2026-09-05: "ruhig unten
                   leerbereich, so das man durch klick auf das
                   inhaltsverzeichnis direkt oben den punkt immer hat"). Sized
                   in viewport height because that is what "scrolled to the
                   top" is measured against, and hidden from assistive tech —
                   it is scroll room, not content. -->
              <div class="tail" aria-hidden="true"></div>
            </div>
          </div>
        } @else {
          <header class="hero">
            <p class="state">{{ 'news.patch.dossier.unknown' | translate:{ line: line() } }}</p>
          </header>
        }
      </div>
    </sc-popup>
    <sc-share-button [shareTitle]="title()" />
  `,
  styles: [`
    :host { display: block; }
    /* Frame, head, ✕, scrim and width come from <sc-popup kind="large">; the
       scaffold's body (.scp-b) is the scroller. */
    .hero {
      position: sticky; top: 0; z-index: 2; padding: 12px 20px 12px;
      background: linear-gradient(160deg, var(--sc-bg-3) 0%, var(--sc-bg-1) 60%); border-bottom: 1px solid var(--sc-border);
    }
    .hero[data-status='live'] { background: linear-gradient(160deg, color-mix(in srgb, var(--sc-success) 16%, var(--sc-bg-1)), var(--sc-bg-1) 60%); }
    .hero[data-status='next'], .hero[data-status='ptu'], .hero[data-status='evocati'] { background: linear-gradient(160deg, color-mix(in srgb, var(--sc-accent) 16%, var(--sc-bg-1)), var(--sc-bg-1) 60%); }
    .hero-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .stab { margin-left: auto; }
    .status {
      display: inline-flex; align-items: center; padding: 4px 12px; border-radius: 8px; font-family: var(--sc-font-display);
      font-size: max(0.7rem, var(--sc-fs-floor)); letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600; white-space: nowrap;
    }
    .status[data-status='live'] { color: var(--sc-bg-0); background: var(--sc-success); }
    .status[data-status='next'], .status[data-status='ptu'] { color: var(--sc-accent); border: 1.5px solid var(--sc-accent); }
    .status[data-status='evocati'] { color: var(--sc-fg-1); border: 1.5px solid color-mix(in srgb, var(--sc-fg-1) 50%, transparent); }
    .status[data-status='superseded'], .status[data-status='other'] { color: var(--sc-fg-2); border: 1.5px solid color-mix(in srgb, var(--sc-fg-2) 40%, transparent); }
    .sel { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 8px 0 0; font-size: max(0.84rem, var(--sc-fs-floor)); color: var(--sc-fg-1); }
    .sel-v { font-family: var(--sc-font-display); font-size: 1.05rem; font-weight: 600; color: var(--sc-fg-0); overflow-wrap: anywhere; }
    .sel time { color: var(--sc-fg-2); font-size: max(0.74rem, var(--sc-fs-floor)); }
    .sel .src { margin-left: 0; }
    .state { margin: 8px 0 0; font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-1); line-height: 1.5; }
    .src { color: var(--sc-accent); text-decoration: none; font-size: max(0.72rem, var(--sc-fs-floor)); margin-left: 8px; white-space: nowrap; }
    .src:hover { text-decoration: underline; }

    .body { display: grid; grid-template-columns: 180px minmax(0, 1fr); }
    .body.no-toc { grid-template-columns: minmax(0, 1fr); }
    .col { min-width: 0; }
    /* β: running text caps at the measure; cards and grids in the column keep its width. */
    :host-context([data-layout]) .col :where(p, li) { max-width: var(--sc-measure); }
    .sec { padding: 16px 20px 18px; border-bottom: 1px solid var(--sc-border); scroll-margin-top: 96px; }
    .sec:last-child { border-bottom: 0; }
    /* Sections fly in from the side as the dossier opens — the panel is a
       document that assembles itself rather than one that is simply there. */
    .sec { animation: pd-in 0.4s cubic-bezier(0.22, 0.9, 0.3, 1) both; }
    .sec:nth-child(2) { animation-delay: 60ms; }
    .sec:nth-child(3) { animation-delay: 120ms; }
    .sec:nth-child(4) { animation-delay: 180ms; }
    @keyframes pd-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
    /* Picked from the table of contents: the section says "here I am" for a
       moment, because a smooth scroll that lands on a heading among four
       identical headings leaves the reader checking which one moved. */
    .sec.flash { animation: pd-flash 1.25s ease-out; }
    @keyframes pd-flash {
      0% { background: color-mix(in srgb, var(--sc-accent) 22%, transparent); box-shadow: inset 0 0 0 1px var(--sc-accent), 0 0 26px -6px var(--sc-accent); }
      60% { background: color-mix(in srgb, var(--sc-accent) 10%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sc-accent) 45%, transparent), 0 0 14px -8px var(--sc-accent); }
      100% { background: transparent; box-shadow: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .sec, .sec.flash, .fc, .fc.flash { animation: none; }
    }
    /* Scroll room under the last section — see the template comment. */
    .tail { height: 72vh; pointer-events: none; }
    .sec h3 {
      display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin: 0 0 10px;
      font-size: max(0.7rem, var(--sc-fs-floor)); letter-spacing: 0.12em; text-transform: uppercase; color: var(--sc-accent);
    }
    .sec h3 small { font-size: max(0.66rem, var(--sc-fs-floor)); letter-spacing: 0; text-transform: none; color: var(--sc-fg-2); font-weight: 400; }
    .sec h4 { display: flex; align-items: center; gap: 8px; margin: 12px 0 6px; font-size: max(0.68rem, var(--sc-fs-floor)); letter-spacing: 0.1em; text-transform: uppercase; color: var(--sc-fg-1); }
    .ct { font-size: max(0.66rem, var(--sc-fs-floor)); color: var(--sc-fg-2); padding: 1px 8px; border-radius: 999px; background: var(--sc-bg-1); border: 1px solid var(--sc-border); letter-spacing: 0; text-transform: none; }
    .muted { margin: 0 0 8px; color: var(--sc-fg-2); font-size: max(0.76rem, var(--sc-fs-floor)); }
    mark { background: color-mix(in srgb, var(--sc-accent) 32%, transparent); color: inherit; border-radius: 4px; padding: 0 1px; }

    /* The section menu is the shared rail (icons, light bar, names on hover) — inline, because the file is a dialog. */
    .toc { padding: 16px 8px 16px 16px; border-right: 1px solid var(--sc-border); }
    .toc ::ng-deep .rail { position: sticky; top: 96px; }

    .prep { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); }
    .prep li { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); }
    .pk-label { font-size: max(0.62rem, var(--sc-fs-floor)); letter-spacing: 0.12em; text-transform: uppercase; color: var(--sc-fg-2); }
    .pk-value { font-size: max(0.86rem, var(--sc-fs-floor)); font-weight: 600; color: var(--sc-fg-0); }
    .prep li[data-tone='kept'] .pk-value { color: var(--sc-success); }
    .prep li[data-tone='wiped'] { border-color: var(--sc-warning); }
    .prep li[data-tone='wiped'] .pk-value { color: var(--sc-warning); }
    .wipe-tag { padding: 2px 8px; border-radius: 4px; background: var(--sc-warning); color: var(--sc-bg-0); font-weight: 700; letter-spacing: 0.1em; }
    .lines { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
    .lines li { position: relative; padding-left: 14px; font-size: max(0.76rem, var(--sc-fs-floor)); color: var(--sc-fg-1); line-height: 1.45; }
    .lines li::before { content: '▪'; position: absolute; left: 0; color: var(--sc-accent); font-size: 0.6em; top: 0.4em; }

    /* Roadmap cards read horizontal: the picture owns the left ~40 % at full
       card height, the text sits beside it. Owner feedback on the first
       signed-in look: "zu wenig Bildfläche … etwas horizontaler". Two cards
       per row at dossier width, one on phones. */
    .cards { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); }
    .fc {
      display: grid; grid-template-columns: minmax(150px, 40%) minmax(0, 1fr);
      border: 1px solid var(--sc-border); border-radius: 8px; overflow: hidden; background: var(--sc-bg-1);
      animation: pd-card-in 0.34s ease-out both; animation-delay: var(--in-delay, 0ms);
    }
    @keyframes pd-card-in { from { opacity: 0; transform: translateY(10px) scale(0.985); } to { opacity: 1; transform: none; } }
    /* Arrived here from the board's teaser: the card says "here I am", the
       same way a section picked from the table of contents does. */
    .fc { scroll-margin-top: 110px; scroll-margin-bottom: 24px; }
    .fc.flash { animation: pd-flash 1.25s ease-out; border-color: var(--sc-accent); }
    .fc.noimg, .fc.noimg.open { grid-template-columns: minmax(0, 1fr); }
    /* Picture and text keep their cells even when something else lands in the
       card (a browser extension injects an <img> next to links — QA wave 3). */
    .fc > .img { grid-column: 1; grid-row: 1; }
    .fc > .bd { grid-column: 2; grid-row: 1; }
    .fc.noimg > .bd { grid-column: 1; }
    .st-line { font-size: max(0.56rem, var(--sc-fs-floor)); letter-spacing: 0.1em; text-transform: uppercase; color: var(--sc-fg-2); }
    .st-line[data-status='released'] { color: var(--sc-success); }
    .st-line[data-status='committed'] { color: var(--sc-accent); }
    .fk { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 4px 24px; margin-top: 8px; }
    .fk-col { min-width: 0; }
    .gallery { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 160px), 1fr)); }
    .gallery a { display: block; aspect-ratio: 16 / 10; border: 1px solid var(--sc-border); border-radius: 8px; overflow: hidden; background: var(--sc-bg-3); }
    .gallery a:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
    .gallery img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.3s ease; }
    .gallery a:hover img { transform: scale(1.04); }
    .src-line { display: inline-block; margin: 12px 0 0; }
    .fc.open { grid-column: 1 / -1; grid-template-columns: minmax(200px, 34%) minmax(0, 1fr); border-color: color-mix(in srgb, var(--sc-accent) 50%, var(--sc-border)); }
    .fc .img { position: relative; display: block; min-height: 150px; height: 100%; background: linear-gradient(135deg, var(--sc-bg-3), var(--sc-bg-0)); }
    .fc .img img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.3s ease; }
    a.img[href]:hover img { transform: scale(1.04); }
    a.img[href]:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
    .fc .go {
      position: absolute; right: 6px; bottom: 6px; display: inline-flex; align-items: center; justify-content: center;
      width: 20px; height: 20px; border-radius: 4px; font-size: max(0.72rem, var(--sc-fs-floor));
      background: color-mix(in srgb, var(--sc-bg-0) 78%, transparent); color: var(--sc-accent);
      opacity: 0; transition: opacity 0.2s ease;
    }
    a.img[href]:hover .go, a.img[href]:focus-visible .go { opacity: 1; }
    .fc .st { position: absolute; left: 8px; top: 8px; padding: 2px 6px; border-radius: 4px; background: color-mix(in srgb, var(--sc-bg-0) 80%, transparent); font-size: max(0.56rem, var(--sc-fs-floor)); letter-spacing: 0.1em; text-transform: uppercase; color: var(--sc-fg-2); }
    .fc .st[data-status='released'] { color: var(--sc-success); }
    .fc .st[data-status='committed'] { color: var(--sc-accent); }
    .fc .bd { display: flex; flex-direction: column; gap: 5px; padding: 10px 12px 12px; min-width: 0; }
    .fc .nm { font-size: max(0.8rem, var(--sc-fs-floor)); font-weight: 600; color: var(--sc-fg-0); }
    .fc .short, .fc .long { margin: 0; font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-1); line-height: 1.45; }
    .fc .long { border-top: 1px dashed var(--sc-border); padding-top: 6px; }
    .fc .notes { list-style: none; margin: 4px 0 0; padding: 6px 0 0; border-top: 1px solid var(--sc-border); display: flex; flex-direction: column; gap: 3px; }
    .fc .notes .lb { font-size: max(0.56rem, var(--sc-fs-floor)); letter-spacing: 0.12em; text-transform: uppercase; color: var(--sc-success); }
    .fc .notes li { position: relative; padding-left: 12px; font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-0); }
    .fc .notes li::before { content: '▪'; position: absolute; left: 0; color: var(--sc-success); font-size: 0.6em; top: 0.4em; }
    .fc .more { align-self: flex-start; margin-top: auto; padding: 4px 0; min-height: var(--sc-tap-min); border: 0; background: transparent; color: var(--sc-accent); font: inherit; font-size: max(0.7rem, var(--sc-fs-floor)); cursor: pointer; }
    .fc .more:hover { text-decoration: underline; }
    .pill-btn {
      display: inline-flex; align-items: center; min-height: var(--sc-tap-min); padding: 4px 12px; border-radius: 999px;
      border: 1px solid var(--sc-border); background: transparent; color: var(--sc-fg-1); font: inherit;
      font-size: max(0.72rem, var(--sc-fs-floor)); letter-spacing: 0; text-transform: none; cursor: pointer;
    }
    .pill-btn:hover { border-color: var(--sc-accent); color: var(--sc-fg-0); }
    .pill-btn.active { background: color-mix(in srgb, var(--sc-accent) 18%, transparent); border-color: var(--sc-accent); }
    .pill-btn:disabled { opacity: 0.6; cursor: default; }
    .leftover { margin-top: 12px; }
    details summary { cursor: pointer; min-height: var(--sc-tap-min); display: flex; align-items: center; gap: 8px; font-size: max(0.76rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    details summary:hover { color: var(--sc-accent); }
    details[open] > summary { color: var(--sc-fg-0); margin-bottom: 6px; }

    .s-field { position: relative; display: flex; max-width: 480px; /* overlay-size: exception — a search field inside the sheet */ }
    .s-input {
      flex: 1 1 auto; min-height: var(--sc-tap-min); padding: 8px 40px 8px 12px; border: 1px solid var(--sc-border); border-radius: 8px;
      background: var(--sc-bg-0); color: var(--sc-fg-0); font: inherit; font-size: max(0.86rem, var(--sc-fs-input));
    }
    .s-input:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .s-input::-webkit-search-cancel-button { display: none; }
    .s-clear { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); min-width: var(--sc-tap-min); min-height: var(--sc-tap-min); border: 0; background: transparent; color: var(--sc-fg-2); font-size: 1.2rem; cursor: pointer; }
    .coverage { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin: 8px 0; font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .coverage b { color: var(--sc-fg-0); }
    .hits { list-style: none; margin: 0 0 10px; padding: 0; }
    .hits li { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 12px; padding: 7px 0; border-top: 1px solid color-mix(in srgb, var(--sc-border) 60%, transparent); font-size: max(0.76rem, var(--sc-fs-floor)); }
    .hits .w { font-size: max(0.66rem, var(--sc-fs-floor)); color: var(--sc-fg-2); display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .hits .c small { display: block; color: var(--sc-fg-2); font-size: max(0.62rem, var(--sc-fs-floor)); }
    .tag { display: inline-flex; padding: 1px 7px; border-radius: 999px; font-size: max(0.6rem, var(--sc-fs-floor)); font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; color: var(--sc-fg-2); border: 1px solid color-mix(in srgb, var(--sc-fg-2) 45%, transparent); }
    .tag[data-stage='live'] { color: var(--sc-success); border-color: color-mix(in srgb, var(--sc-success) 55%, transparent); }
    .tag[data-stage='ptu'] { color: var(--sc-accent); border-color: color-mix(in srgb, var(--sc-accent) 55%, transparent); }
    .tag[data-stage='hotfix'] { color: var(--sc-warning); border-color: color-mix(in srgb, var(--sc-warning) 55%, transparent); }
    .entries { list-style: none; margin: 0; padding: 0; }
    .wave > details > summary { gap: 8px; }
    .wave time { color: var(--sc-fg-2); font-size: max(0.7rem, var(--sc-fs-floor)); }

    @media (max-width: 720px) {
      .hero { padding: 10px 14px 10px; }
      .body { grid-template-columns: minmax(0, 1fr); }
      /* Phone: the rail becomes the pinned pill row (the shared rail does it itself). */
      .toc { position: sticky; top: 84px; z-index: 2; padding: 0; border-right: 0; }
      .toc ::ng-deep .rail { position: static; }
      .sec { padding: 12px 14px 14px; scroll-margin-top: 140px; }
      .fc, .fc.open { grid-template-columns: minmax(0, 1fr); }
      .fc .img { min-height: 120px; height: 120px; }
      .hits li { grid-template-columns: 1fr; gap: 3px; }
    }
  `],
})
export class PatchDossierComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly svc = inject(NewsService);
  readonly roadmap = inject(RoadmapService);
  private readonly t = inject(TranslateService);
  private readonly locale = inject(LocaleService);
  private readonly overlayOrigin = inject(OverlayOriginService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly stability = inject(PatchStabilityService);
  private readonly buildVotes = inject(ChannelBuildVotesService);
  private readonly auth = inject(AuthService);
  readonly anchorId = anchorId;
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment, { initialValue: null });

  /** Route params, bound by the router. */
  readonly line = input.required<string>();
  readonly q = input<string>('');
  /**
   * One roadmap card's id, from the board's teaser strip (`?focus=1589`).
   *
   * "wenn man auf ein bildchen dort schon draufklickt sollte sofort das
   * spezifische roadmap icon geöffnet werden bzw. dort hingescrollt werden"
   * (feedback fdaad6b7) — so the dossier opens that entry expanded, scrolls it
   * into view and lights it, instead of dropping the reader at the top of a
   * list of a dozen cards.
   */
  readonly focus = input<string>('');
  /**
   * One note of the line, from a version row on the board (`?note=<id>`).
   *
   * "wenn ich auf Patch 4.10.3 klicke, will ich auch zu den Änderungen zu
   * 4.10.3 kommen" (feedback #317): the dossier then reads THAT note — its
   * contents lead the page, the source link goes to it — and the hero keeps the
   * main line as the frame it belongs to, with a way back to the whole patch.
   * An id that names no note of this line is ignored.
   */
  readonly note = input<string>('');

  readonly query = signal('');
  readonly tokens = computed(() => tokenizeQuery(this.query()));
  /**
   * True when the reader arrived from the board's search. Read from the route,
   * not from the field: typing in the section must never reshuffle the page,
   * and a routed overlay that is reused for another line has to notice.
   *
   * The router binds a MISSING query param as `undefined`, which overrides the
   * input's declared default — hence the guard, not `q().trim()`.
   */
  private readonly openedWithQuery = computed(() => (this.q() ?? '').trim().length > 0);
  /** What the reader last clicked or scrolled to; null while they have not chosen. */
  private readonly chosen = signal<SectionId | null>(null);
  /**
   * The highlighted entry: the reader's choice while it still exists, else the
   * first section of the current order. A section arriving late (an outline
   * loads and `prep` appears) must not throw the highlight back to the top.
   */
  readonly active = computed<SectionId>(() => {
    const secs = this.sections();
    const c = this.chosen();
    return c && secs.includes(c) ? c : (secs[0] ?? 'contents');
  });
  readonly allLong = signal(false);
  readonly notesOpen = signal(false);
  /** The section that was just jumped to; cleared when its glow has run. */
  readonly flash = signal<SectionId | null>(null);
  /** The roadmap card that was just jumped to — same idea, one level down. */
  readonly flashCard = signal<string | null>(null);
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  private cardFlashTimer: ReturnType<typeof setTimeout> | null = null;
  readonly generalKeys = GENERAL_PREP_KEYS;
  private readonly longOverride = signal<ReadonlyMap<string, boolean>>(new Map());
  private readonly entryOverride = signal<ReadonlyMap<string, boolean>>(new Map());
  readonly now = signal(Date.now());
  private readonly clockTimer = setInterval(() => this.now.set(Date.now()), 30_000);
  private scrollListener?: () => void;
  private previousOverflow = '';
  /**
   * `#stabilitaet` (from a chip) or `#pd-<section>` (a shared link to one section): bring that
   * section into view and light it once it exists.
   */
  private readonly jumpToFragment = effect(() => {
    const id = sectionOfFragment(this.fragment());
    if (!id || !this.sections().includes(id)) return;
    untracked(() => setTimeout(() => {
      this.host.nativeElement.querySelector<HTMLElement>(`#${anchorId(id)}`)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
      this.glow(id);
    }));
  });
  /** The carried-in query focuses `fixed` once, not on every recompute. */

  readonly card = computed<StackCard | null>(() =>
    stackCardFor(this.line(), this.svc.patchLines(), this.roadmap.roadmap()),
  );
  readonly title = computed(() => {
    const c = this.card();
    return c && !c.line ? this.t.instant('news.patch.otherLine') : this.t.instant('news.patch.line', { version: this.line() });
  });

  /** The note picked on the board (`?note=`), when it belongs to this line. */
  readonly selectedEntry = computed<PatchNoteEntry | null>(() => {
    const id = (this.note() ?? '').trim();
    if (!id) return null;
    return this.card()?.group?.entries.find((e) => String(e.item.id) === id) ?? null;
  });
  /** The picked note's own version (4.10.3) — only when it is a point release, not the line itself. */
  readonly selectedVersion = computed<string | null>(() => {
    const e = this.selectedEntry();
    return e?.version && releaseLabel(e.version) !== this.line() ? releaseLabel(e.version) : null;
  });
  /** The roadmap release is the MAIN line's content — a picked point release shows its own note instead. */
  readonly shownRelease = computed(() => (this.selectedEntry() ? null : this.card()?.release ?? null));

  /** The note that describes the patch right now: the picked one, else the earliest Live note, else the newest test wave. */
  readonly currentEntry = computed<PatchNoteEntry | null>(() => {
    const picked = this.selectedEntry();
    if (picked) return picked;
    const g = this.card()?.group;
    if (!g) return null;
    const live = g.entries.filter((e) => e.facet === 'live');
    if (live.length > 0) return live.reduce((a, b) => (Date.parse(b.item.publishedAt) < Date.parse(a.item.publishedAt) ? b : a));
    return g.entries[0] ?? null;
  });
  readonly currentOutline = computed(() => {
    const e = this.currentEntry();
    return e ? this.roadmap.outlineFor(threadSlugOf(e.item.url)) : null;
  });
  readonly sourceUrl = computed(() => this.currentEntry()?.item.url ?? null);

  /** The note's "Important Build Info" block, raw. */
  private readonly prepRaw = computed(() => extractPrep(this.currentOutline()));
  /** First steps: only when the note says something to do or know. */
  readonly prep = computed(() => {
    const p = this.prepRaw();
    return p && (p.items.length > 0 || p.testingFocus.length > 0) ? p : null;
  });
  readonly fixedLines = computed(() => extractFixed(this.currentOutline()));
  readonly knownLines = computed(() => this.prepRaw()?.knownIssues ?? []);
  /** "Bilder aus diesem Patch": roadmap card pictures plus image links of the note, from data already loaded. */
  readonly gallery = computed<{ url: string; name: string }[]>(() => {
    const seen = new Set<string>();
    const out: { url: string; name: string }[] = [];
    const add = (url: string | null | undefined, name: string) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      out.push({ url, name });
    };
    for (const c of this.shownRelease()?.cards ?? []) add(c.thumbnail, c.name);
    for (const u of extractImages(this.currentOutline())) add(u, '');
    return out.slice(0, 12);
  });
  readonly previous = computed(() => {
    const c = this.card();
    return c && c.line ? this.stability.previousOf(c.line) : null;
  });
  /** The hero chip: the line's stability, comparison against the nearest older patch. */
  readonly chip = computed(() => {
    const c = this.card();
    const p = this.previous();
    return chipFromVerdict(this.verdict(), { previous: p?.percent ?? null, previousLabel: p?.line ?? null, finished: c?.status === 'superseded' });
  });
  /** The line's stability, for the hero chip — only once it has shipped. */
  readonly verdict = computed(() => {
    const c = this.card();
    return c && c.line && c.liveAt !== null ? this.stability.verdictFor(c.line) : null;
  });
  readonly categories = computed(() => groupCardsByCategory(this.card()?.release?.cards ?? []));
  readonly matches = computed(() => matchNotesToCards(this.shownRelease()?.cards ?? [], this.currentOutline()));
  readonly leftover = computed(() => this.matches().leftover);
  readonly hasContents = computed(() => !!this.card()?.release || this.currentEntry() !== null);
  readonly hasCycle = computed(() => {
    const c = this.card();
    return !!c && (c.liveAt !== null || c.firstTestAt !== null || c.status === 'next');
  });
  /**
   * The sections in the order the patch's status makes them interesting —
   * `sectionOrder()` decides, this only drops the ones without data.
   *
   * One exception: a reader who arrived from the board's search came for the
   * hit list, so `fixed` leads for them. Putting it first beats scrolling to
   * it — the sections above load images and grow after the first render, and
   * a scroll aimed at the old layout lands in the wrong place. Latched at
   * open, so typing in the field later never reshuffles the page.
   */
  /** Running Hotfix / PTU builds of this line (#885) — their vote cards sit right under the LIVE stability. */
  readonly builds = computed(() => this.buildVotes.forLine(this.line()));
  private readonly loadBuildVotes = effect(() => {
    void this.auth.user()?.id; // a change of account empties the votes: ask again
    untracked(() => this.buildVotes.ensure());
  });

  readonly sections = computed<SectionId[]>(() => {
    const c = this.card();
    const votable = c?.status === 'live' && !!this.verdict() && !this.verdict()?.insufficient;
    const has: Record<SectionId, boolean> = {
      stabilitaet: !!this.verdict(),
      community: votable,
      urteil: votable,
      builds: this.builds().length > 0,
      first: !!this.prep(),
      contents: this.hasContents(),
      fixed: !!c?.group,
      next: this.hasCycle(),
    };
    const out = sectionOrder().filter((id) => has[id]);
    if (this.openedWithQuery() && out.includes('fixed')) return ['fixed', ...out.filter((id) => id !== 'fixed')];
    return out;
  });

  readonly waves = computed<PatchWaveGroup[]>(() => groupWaves(this.card()?.group?.entries ?? []));
  readonly loadedCount = computed(() => {
    this.roadmap.outlines();
    return (this.card()?.group?.entries ?? []).filter((e) => this.roadmap.hasOutline(threadSlugOf(e.item.url))).length;
  });
  readonly pendingCount = computed(() => {
    this.roadmap.pending();
    return (this.card()?.group?.entries ?? []).filter((e) => this.roadmap.isPending(threadSlugOf(e.item.url))).length;
  });

  /** Bullet hits across the line's loaded notes, each with its heading path. */
  readonly hits = computed<NoteHit[]>(() => {
    const tokens = this.tokens();
    const entries = this.card()?.group?.entries ?? [];
    if (tokens.length === 0) return [];
    this.roadmap.outlines();
    const out: NoteHit[] = [];
    for (const entry of entries) {
      const outline = this.roadmap.outlineFor(threadSlugOf(entry.item.url));
      if (!outline || outlineMatchCount(outline, tokens) === 0) continue;
      for (const section of filterSections(outlineSections(outline.nodes), tokens)) {
        for (const group of section.groups) {
          for (const node of group.nodes) {
            if (!matchesFuzzy(node.text, tokens)) continue;
            out.push({ entry, path: [section.heading, group.label].filter(Boolean).join(' › '), text: node.text });
          }
        }
      }
    }
    return out;
  });
  readonly hitNotes = computed(() => new Set(this.hits().map((h) => h.entry.item.id)).size);

  /** The board's query arrives once via the route; the field takes over from there. */
  private readonly seedQuery = effect(() => {
    const q = this.q();
    untracked(() => {
      if (q && !this.query()) this.query.set(q);
    });
  });

  /** The current note's contents are what three of the four sections read from. */
  private readonly fetchCurrent = effect(() => {
    const e = this.currentEntry();
    if (e) untracked(() => this.roadmap.requestOutlines([threadSlugOf(e.item.url)]));
  });

  private readonly loadRoadmapOnce = effect(() => {
    void this.roadmap.loadRoadmap();
  });

  /**
   * Open the roadmap card the reader clicked on the board — once.
   *
   * Latched on the id rather than run on every recompute: the roadmap payload
   * and the note outlines arrive at their own pace, and a scroll that
   * re-triggers whenever one of them lands would fight the reader for the
   * scroll position. Runs when the card actually EXISTS in the release, so an
   * id from a stale link is simply ignored.
   */
  private focusedCard = '';
  private readonly openFocusedCard = effect(() => {
    const id = (this.focus() ?? '').trim();
    const exists = (this.card()?.release?.cards ?? []).some((c) => c.id === id);
    if (!id || !exists || this.focusedCard === id) return;
    untracked(() => {
      this.focusedCard = id;
      this.chosen.set('contents');
      const next = new Map(this.longOverride());
      next.set(id, true);
      this.longOverride.set(next);
      this.revealCard(id);
    });
  });

  /**
   * Scroll one roadmap card into view and light it.
   *
   * After a frame, because the effect runs while the section is still being
   * rendered — and by data attribute rather than by `#id`, since RSI's card ids
   * are theirs to shape and a selector built from foreign text is a bug
   * waiting for the first id with a dot in it.
   */
  private revealCard(id: string): void {
    const run = () => {
      const el = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.fc'))
        .find((n) => n.dataset['card'] === id);
      if (!el) return;
      el.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      if (this.cardFlashTimer !== null) clearTimeout(this.cardFlashTimer);
      this.flashCard.set(id);
      this.cardFlashTimer = setTimeout(() => this.flashCard.set(null), 1400);
    };
    if (typeof requestAnimationFrame === 'undefined') run();
    else requestAnimationFrame(run);
  }

  ngOnInit(): void {
    if (typeof document !== 'undefined') {
      this.previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
  }

  ngAfterViewInit(): void {
    const panel = this.host.nativeElement.querySelector<HTMLElement>('.scp-b');
    if (panel) {
      this.scrollListener = onScrollTick(() => this.syncActive(panel), { target: panel });
    }
  }

  ngOnDestroy(): void {
    if (typeof document !== 'undefined') document.body.style.overflow = this.previousOverflow;
    clearInterval(this.clockTimer);
    if (this.flashTimer !== null) clearTimeout(this.flashTimer);
    if (this.cardFlashTimer !== null) clearTimeout(this.cardFlashTimer);
    this.scrollListener?.();
  }

  /** Escape inside the panel (ScDialogDirective) and the ✕ close; a click on the scrim does not. */
  onEscape(): void {
    // History back when the board is the entry before (Forward reopens the dossier); never a pushed entry.
    this.overlayOrigin.close(['/verse/patches'], { queryParams: this.closeParams() });
  }

  /** The ✕ is a real anchor: only a plain left click closes in place, modified clicks stay the browser's. */
  onClose(ev: MouseEvent): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    this.onEscape();
  }

  /** Closing keeps the board's search as it was. */
  closeParams(): Record<string, string> | null {
    return this.q() ? { q: this.q() } : null;
  }

  /**
   * The i18n key for a section's TOC label AND its heading — one source, so
   * the two can never say different things. Two sections change with status:
   * "when is the NEXT one?" is the wrong question on a patch that has not
   * shipped yet (there it is "when does THIS one land?"), and on a superseded
   * patch both that and the preparation are past tense.
   */
  sectionKey(id: SectionId): string {
    const status = this.card()?.status ?? 'other';
    const unreleased = status === 'next' || status === 'evocati' || status === 'ptu';
    if (id === 'next' && unreleased) return 'news.patch.dossier.section.nextThis';
    if (id === 'next' && status === 'superseded') return 'news.patch.dossier.section.nextPast';
    if (id === 'first' && status === 'superseded') return 'news.patch.dossier.section.prepPast';
    return 'news.patch.dossier.section.' + id;
  }

  /** Icon of each section (24x24, stroked). */
  private static readonly ICONS: Readonly<Record<SectionId, string>> = {
    stabilitaet: 'M3 12h4l2-6 4 12 2-6h6',
    builds: 'M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4',
    community: 'M4 19V9M10 19V5M16 19v-7M22 19H2',
    urteil: 'M5 12l4 4 10-10',
    first: 'M5 7l2 2 3-3M13 7h7M5 15l2 2 3-3M13 15h7',
    contents: 'M4 6h16M4 12h16M4 18h10',
    fixed: 'M14 6l4 4-9 9H5v-4zM12 8l4 4',
    next: 'M5 12h14M13 6l6 6-6 6',
  };
  private readonly lang = translateTick(this.t);

  /** The rail's stops: the sections in the page's order, names following the language. */
  readonly railItems = computed<SectionRailItem[]>(() => {
    this.lang();
    const active = this.active();
    return this.sections().map((s) => {
      const label = this.t.instant(this.sectionKey(s)) as string;
      return { id: s, href: '#' + anchorId(s), label, icon: PatchDossierComponent.ICONS[s], active: active === s, current: 'location' as const };
    });
  });

  onRailGo({ event, item }: SectionRailGo): void {
    this.onToc(event, item.id as SectionId);
  }

  onToc(ev: MouseEvent, id: SectionId): void {
    if (!isPlainLeftClick(ev)) return;
    const target = this.host.nativeElement.querySelector<HTMLElement>(`#${anchorId(id)}`);
    if (!target) return;
    ev.preventDefault();
    this.chosen.set(id);
    target.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    this.glow(id);
  }

  /**
   * Light the jumped-to section for a moment. Re-triggering while a previous
   * glow runs has to clear the class first — a CSS animation does not restart
   * on an element that already carries it, so the second click on the same
   * entry would do nothing visible.
   */
  private glow(id: SectionId): void {
    if (this.flashTimer !== null) clearTimeout(this.flashTimer);
    this.flash.set(null);
    if (typeof requestAnimationFrame === 'undefined') {
      this.flash.set(id);
    } else {
      requestAnimationFrame(() => this.flash.set(id));
    }
    this.flashTimer = setTimeout(() => this.flash.set(null), 1400);
  }

  /** Last section whose heading passed the reading line is the one being read. */
  private syncActive(panel: HTMLElement): void {
    const line = panel.getBoundingClientRect().top + (panel.querySelector<HTMLElement>('.hero')?.offsetHeight ?? 0) + SPY_CLEARANCE_PX;
    let next: SectionId = this.sections()[0] ?? 'contents';
    for (const id of this.sections()) {
      const el = panel.querySelector<HTMLElement>(`#${anchorId(id)}`);
      if (el && el.getBoundingClientRect().top <= line) next = id;
    }
    if (panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 4) next = this.sections()[this.sections().length - 1] ?? next;
    if (next !== this.active()) this.chosen.set(next);
  }

  stateLine(): string {
    const c = this.card();
    if (!c) return '';
    const parts: string[] = [];
    if (c.status === 'live' && c.liveAt) parts.push(this.t.instant('news.patch.stack.liveSince', { date: this.date(c.liveAt) }));
    if ((c.status === 'ptu' || c.status === 'evocati') && c.firstTestAt) {
      parts.push(this.t.instant('news.patch.stack.inRing', { ring: this.t.instant('news.patch.stage.' + c.status), n: c.waveCount, ago: c.group ? relativeTime(c.group.latestAt, this.now(), (k, p) => this.t.instant(k, p)) : '' }));
    }
    if (c.status === 'superseded' && c.liveAt) parts.push(this.t.instant('news.patch.stack.liveSpan', { from: this.date(c.liveAt), to: c.supersededAt ? this.date(c.supersededAt) : '' }));
    if (c.status === 'next') parts.push(c.release?.quarter ? this.t.instant('news.patch.stack.plannedFor', { quarter: c.release.quarter }) : this.t.instant('news.patch.stack.noBuild'));
    if (c.hotfixCount > 0) {
      parts.push(c.hotfixCount === 1
        ? this.t.instant('news.patch.stack.hotfixOne', { date: c.lastHotfixAt ? this.date(c.lastHotfixAt) : '' })
        : this.t.instant('news.patch.stack.hotfixes', { n: c.hotfixCount, date: c.lastHotfixAt ? this.date(c.lastHotfixAt) : '' }));
    }
    if (c.noteCount > 0) parts.push(this.t.instant('news.patch.stack.notes', { n: c.noteCount }));
    if (c.plannedCount > 0) parts.push(this.t.instant('news.patch.stack.planned', { n: c.plannedCount }));
    return parts.join(' · ');
  }

  bulletsFor(item: RoadmapCard): string[] | null {
    const lines = this.matches().byCard.get(item.id);
    return lines && lines.length > 0 ? lines : null;
  }
  isLong(id: string): boolean {
    return this.longOverride().get(id) ?? this.allLong();
  }
  toggleLong(id: string): void {
    const next = new Map(this.longOverride());
    next.set(id, !this.isLong(id));
    this.longOverride.set(next);
  }
  toggleAllLong(): void {
    this.allLong.update((v) => !v);
    this.longOverride.set(new Map());
  }

  onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }
  clearQuery(): void {
    this.query.set('');
  }
  /** Fetch every note of the line — the "search the remaining waves" action, bounded by the service's concurrency. */
  loadAll(): void {
    const slugs = (this.card()?.group?.entries ?? []).map((e) => threadSlugOf(e.item.url)).filter(Boolean);
    this.roadmap.requestOutlines(slugs);
    this.notesOpen.set(true);
  }
  isOpen(entry: PatchNoteEntry): boolean {
    return this.entryOverride().get(entry.item.id) ?? false;
  }
  toggleEntry(id: string): void {
    const next = new Map(this.entryOverride());
    next.set(id, !(next.get(id) ?? false));
    this.entryOverride.set(next);
  }
  slugOf(entry: PatchNoteEntry): string {
    return threadSlugOf(entry.item.url);
  }
  /** Every spelling of the query — a British search still lights up American text. */
  private readonly marks = computed(() => fuzzyTokens(this.tokens()));

  mark(text: string): HighlightSegment[] {
    return highlightSegments(text, this.marks());
  }

  /** RSI's own Release View entry for a roadmap card; '' when it has no id. */
  cardUrl(item: RoadmapCard): string {
    return roadmapCardUrl(item);
  }
  relTime(iso: string): string {
    return relativeTime(iso, this.now(), (k, p) => this.t.instant(k, p));
  }
  private date(ms: number): string {
    try {
      return new Intl.DateTimeFormat(this.locale.intlLocale(), { day: 'numeric', month: 'short' }).format(ms);
    } catch {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
}
