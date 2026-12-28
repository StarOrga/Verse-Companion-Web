import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ReleaseNotesService } from './release-notes.service';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { BetaService } from '../core/beta.service';
import { ScSkeletonComponent } from '../shared/skeleton/skeleton.component';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { ReleaseWeekComponent } from './release-week.component';
import { ReleaseLinkPipe } from './release-link.pipe';
import { weekSummary } from './release-week';
import { ReleaseStatsComponent } from './release-stats.component';
import { releaseStats } from './release-stats';

/** Releases rendered per batch; the next batch loads when the end scrolls near. */
const BATCH = 5;
/** The newest releases open by default; older ones start folded to their headlines. */
const OPEN_BY_DEFAULT = 3;

/** Keep-a-Changelog standard categories that get a localized, colored tag. */
const KNOWN_CATEGORIES = ['added', 'changed', 'fixed', 'removed', 'deprecated', 'security'] as const;
type KnownCategory = (typeof KNOWN_CATEGORIES)[number];

/** Generator areas that are their own app of this repo: their entries carry an app tag. */
const APP_AREAS: ReadonlySet<string> = new Set(['uploader', 'starscape', 'extension']);

/**
 * "What's New" — the in-app release notes, rendered from the build-time
 * `/release-notes.json` (generated from CHANGELOG.md). Viewer-accessible.
 *
 * Long history, short attention span: five releases render first, an end
 * sentinel loads the next five as the reader nears the bottom, the newest
 * three are open and older ones fold to their section headlines.
 *
 * Above the timeline a tally (releases so far, release rhythm, record day)
 * counts up on load, then a "Diese Woche" notice ranks the current calendar week's
 * biggest topics (none when the week is empty). Every app of the repo writes
 * into the one CHANGELOG; entries of the Data Uploader, Starscape and the
 * browser extension carry an app tag, and an entry about a page links to it.
 */
@Component({
  selector: 'sc-release-notes',
  standalone: true,
  imports: [ScDatePipe, TranslatePipe, ScSkeletonComponent, ScActionDirective, PageHeaderComponent, RouterLink, ReleaseWeekComponent, ReleaseStatsComponent, ReleaseLinkPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <sc-page-header [title]="'releaseNotes.title' | translate" [subtitle]="'releaseNotes.subtitle' | translate">
        @if (current(); as v) {
          <span phActions class="sc-pill current">{{ 'releaseNotes.current' | translate }} · v{{ v }}</span>
        }
      </sc-page-header>

      @if (loading()) {
        <sc-skeleton class="rn-skel" h="112px" [lines]="4" />
      } @else if (loadError(); as err) {
        <div class="sc-card state" role="alert">
          <p class="state-text">{{ err | translate }}</p>
          <button type="button" scAction tier="secondary" (click)="retry()">{{ 'errors.retry' | translate }}</button>
        </div>
      } @else if (releases().length) {
        @if (stats(); as st) {
          <sc-release-stats class="stats" [stats]="st" />
        }
        @if (week(); as w) {
          <sc-release-week class="week" [summary]="w" />
        }
        <ol class="timeline">
          @for (r of visibleReleases(); track r.version; let i = $index) {
            <li class="release" [id]="'v' + r.version">
              <div class="rel-head">
                <a class="ver mono" routerLink="." [fragment]="'v' + r.version">v{{ r.version }}</a>
                @if (r.date) { <time class="date">{{ toDate(r.date) | scDate }}</time> }
                <button type="button" class="expander"
                        [attr.aria-expanded]="isOpen(r.version, i)"
                        [attr.aria-controls]="isOpen(r.version, i) ? 'rel-' + r.version : null"
                        (click)="toggle(r.version, i)">
                  {{ (isOpen(r.version, i) ? 'releaseNotes.collapse' : 'releaseNotes.expand') | translate }}
                </button>
              </div>
              @if (isOpen(r.version, i)) {
                <div class="rel-body sc-measure" [id]="'rel-' + r.version">
                  @for (s of r.sections; track $index) {
                    <div class="section">
                      <div class="sec-head">
                        @if (kind(s.category); as k) {
                          <span class="tag tag-{{ k }}">{{ 'releaseNotes.cat.' + k | translate }}</span>
                        } @else {
                          <span class="tag tag-other">{{ s.category }}</span>
                        }
                        @if (s.label) { <span class="sec-label">{{ s.label }}</span> }
                      </div>
                      <ul class="items">
                        @for (it of s.items; track $index) {
                          <li>
                            @if (it.area && isApp(it.area)) {
                              <span class="app-tag">{{ 'releaseNotes.area.' + it.area | translate }}</span>
                            }
                            @if (it.title) { <strong>{{ it.title }}</strong> }
                            {{ it.text }}
                            @if (it.link; as link) {
                              <a class="item-link" [routerLink]="link | rnLink"
                                 [attr.aria-label]="'releaseNotes.openLinkAria' | translate: { target: link }">{{ 'releaseNotes.openLink' | translate }} <span aria-hidden="true">→</span></a>
                            }
                          </li>
                        }
                      </ul>
                    </div>
                  }
                </div>
              } @else {
                <div class="rel-folded" [id]="'rel-' + r.version">
                  @for (s of r.sections; track $index) {
                    <span class="sec-head">
                      @if (kind(s.category); as k) {
                        <span class="tag tag-{{ k }}">{{ 'releaseNotes.cat.' + k | translate }}</span>
                      } @else {
                        <span class="tag tag-other">{{ s.category }}</span>
                      }
                      @if (s.label) { <span class="sec-label">{{ s.label }}</span> }
                    </span>
                  }
                </div>
              }
            </li>
          }
        </ol>
        @if (hiddenCount() > 0) {
          <div #sentinel class="sentinel" aria-hidden="true"></div>
          <button type="button" class="load-more" (click)="loadMore()">
            {{ 'releaseNotes.loadMore' | translate: { count: hiddenCount() } }}
          </button>
        }
      } @else {
        <div class="sc-card empty">{{ 'releaseNotes.empty' | translate }}</div>
      }
    </section>
  `,
  styles: [`
    /* No .page sizing: the page runs the full frame like every other page
       (styles.scss, "PAGE FRAME"). */
    /* Reserved height until the list is in: the footer starts below the fold, so the late list
       cannot push it (layout shift). */
    :host { display: block; min-height: 100vh; min-height: 100dvh; }
    sc-page-header { margin-bottom: 1.5rem; }
    .stats, .week { display: block; margin-bottom: var(--sc-space-5); }
    .state { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
    .state-text { margin: 0; color: var(--sc-fg-1); }
    .release { content-visibility: auto; contain-intrinsic-size: auto 160px; }
    .sc-pill.current {
      display: inline-block; font-size: max(0.72rem, var(--sc-fs-floor)); letter-spacing: 0.05em;
      padding: 3px 10px; border-radius: 999px;
      border: 1px solid var(--sc-accent); color: var(--sc-accent);
      background: rgba(0, 212, 255, 0.08); font-family: var(--sc-font-display);
    }
    .empty { text-align: center; color: var(--sc-fg-2); padding: 1.5rem; }
    .sentinel { height: 1px; }
    .load-more {
      display: block; margin: 0.5rem auto 0; padding: 8px 18px;
      border-radius: 999px; cursor: pointer;
      font-family: var(--sc-font-display); font-size: max(0.78rem, var(--sc-fs-floor)); letter-spacing: 0.05em;
      border: 1px solid var(--sc-accent); color: var(--sc-accent);
      background: rgba(0, 212, 255, 0.06);
    }
    .load-more:hover { background: rgba(0, 212, 255, 0.14); }
    .load-more:focus-visible, .expander:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    @media (pointer: coarse) {
      .load-more, .expander { min-height: 48px; min-width: 48px; }
    }

    .timeline { list-style: none; margin: 0; padding: 0; position: relative; }
    .timeline::before {
      content: ''; position: absolute; left: 7px; top: 6px; bottom: 6px;
      width: 2px; background: linear-gradient(var(--sc-accent), transparent);
      opacity: 0.4;
    }
    .release { position: relative; padding: 0 0 1.6rem 30px; scroll-margin-top: calc(var(--sc-topbar-h, 72px) + 12px); }
    .release::before {
      content: ''; position: absolute; left: 0; top: 6px;
      width: 16px; height: 16px; border-radius: 50%;
      background: var(--sc-bg-1); border: 2px solid var(--sc-accent);
      box-shadow: 0 0 8px rgba(0, 212, 255, 0.4);
    }
    .rel-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 0.7rem; flex-wrap: wrap; }
    .ver { font-family: var(--sc-font-display); font-size: 1.05rem; color: var(--sc-fg-1); letter-spacing: 0.04em; text-decoration: none; }
    .ver:hover { color: var(--sc-accent); }
    .ver:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    .date { color: var(--sc-fg-2); font-size: 0.8125rem; }
    .expander {
      margin-left: auto; background: none; border: 0; padding: 4px 8px; cursor: pointer;
      color: var(--sc-accent); font: inherit; font-size: max(0.78rem, var(--sc-fs-floor)); border-radius: 4px;
      min-height: var(--sc-tap-min, 0);
    }
    .expander:hover { color: var(--sc-fg-1); }
    .rel-folded { display: flex; flex-wrap: wrap; gap: 6px 18px; }
    .rel-folded .sec-head { margin: 0; }

    /* The entries are paragraphs (often 300-800 characters), not one-liners, so
       across the full frame a release flows through newspaper columns instead
       of running 170-character lines: one column on a phone, two on a laptop,
       three on a wide screen, each line near a comfortable reading measure.
       A section never splits across columns, so every bullet sits under its
       own category tag (a balanced split left bullets in column 2 unlabelled). */
    .rel-body { columns: 26rem; column-gap: 32px; }
    .section { margin: 0 0 0.9rem; break-inside: avoid; }
    .sec-head { display: flex; align-items: center; gap: 8px; margin-bottom: 0.35rem; flex-wrap: wrap; break-after: avoid; }
    .tag {
      font-size: 0.8125rem; letter-spacing: 0.09em; text-transform: uppercase;
      font-family: var(--sc-font-display); padding: 2px 8px; border-radius: 4px;
      border: 1px solid currentColor;
    }
    .tag-added { color: var(--sc-success); }
    .tag-changed { color: var(--sc-accent); }
    .tag-fixed { color: var(--sc-warning); }
    .tag-removed { color: var(--sc-danger); }
    .tag-deprecated { color: color-mix(in srgb, var(--sc-warning) 50%, var(--sc-danger)); }
    .tag-security { color: color-mix(in srgb, var(--sc-accent) 50%, var(--sc-danger)); }
    .tag-other { color: var(--sc-fg-2); }
    .sec-label { color: var(--sc-fg-1); font-size: 0.9rem; font-weight: 600; }

    /* Block flow, not a grid: plain blocks fragment across columns in every
       engine, grid rows do not everywhere. */
    .items { margin: 0; padding-left: 1.1rem; }
    /* overflow-wrap: a code token in an entry ("ship/weapon/component/item/…",
       a SQL expression) is wider than a phone column and pushed the page wider
       than the screen. */
    .items li { color: var(--sc-fg-2); line-height: 1.5; font-size: 0.9rem; break-inside: avoid; overflow-wrap: anywhere; }
    .items li + li { margin-top: 0.4rem; }
    .items li strong { color: var(--sc-fg-1); font-weight: 600; }
    /* ds-new: app tag on a changelog line (Data Uploader / Starscape / extension) — no catalog chip for it yet */
    .app-tag {
      display: inline-block; margin-right: var(--sc-space-1); padding: 0 var(--sc-space-2);
      border-radius: 4px; border: 1px solid var(--sc-border);
      color: var(--sc-fg-1); font-size: 0.8125rem; line-height: 1.5; vertical-align: baseline;
    }
    .item-link { color: var(--sc-accent); text-decoration: none; white-space: nowrap; border-radius: 4px; }
    .item-link:hover { text-decoration: underline; }
    .item-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .mono { font-family: ui-monospace, monospace; }

    @media (max-width: 560px) {
      .release { padding-left: 24px; }
    }
  `],
})
export class ReleaseNotesComponent implements OnInit {
  private readonly svc = inject(ReleaseNotesService);
  private readonly route = inject(ActivatedRoute);
  private readonly sentinel = viewChild<ElementRef<HTMLElement>>('sentinel');
  /** Shell beta: the footer ends the page, so the list grows by the button only (no chasing footer). */
  private readonly shellBeta = inject(BetaService).isEnabled('shell');

  readonly loading = signal(true);
  /** `errors.*` key while the notes could not be loaded; the page then shows a retry instead of "no notes". */
  readonly loadError = this.svc.error;
  readonly releases = signal(this.svc.notes()?.releases ?? []);
  readonly current = signal<string | null>(this.svc.notes()?.current ?? null);

  /** How many releases are rendered; grows by BATCH. */
  readonly shown = signal(BATCH);
  /** Manual open/fold choices per version; absent = the default for its rank. */
  private readonly toggled = signal<Readonly<Record<string, boolean>>>({});

  readonly visibleReleases = computed(() => this.releases().slice(0, this.shown()));
  /** This calendar week's top topics; null (no notice) when the week has no entries. */
  readonly week = computed(() => weekSummary(this.releases(), this.today()));
  /** Releases so far, release rhythm and record day (#524); null without a dated web release. */
  readonly stats = computed(() => releaseStats(this.releases()));
  /** Injectable "now" for the week notice (tests pin it). */
  readonly today = signal(new Date());
  readonly hiddenCount = computed(() => Math.max(0, this.releases().length - this.shown()));

  constructor() {
    // Infinite scroll: while the end sentinel is (or comes) near the viewport,
    // the next batch loads. Re-armed after every batch so a tall screen keeps
    // filling; the "load more" button stays as the keyboard / no-IO fallback.
    effect((onCleanup) => {
      this.shown();
      const el = this.sentinel()?.nativeElement;
      if (this.shellBeta() || !el || typeof IntersectionObserver === 'undefined') return;
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) this.loadMore();
        },
        { rootMargin: '0px 0px 400px 0px' },
      );
      io.observe(el);
      onCleanup(() => io.disconnect());
    });
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  retry(): void {
    this.loading.set(true);
    void this.load();
  }

  private async load(): Promise<void> {
    const notes = await this.svc.load();
    if (notes) {
      this.releases.set(notes.releases);
      this.current.set(notes.current);
      this.revealFragment();
    }
    this.loading.set(false);
  }

  loadMore(): void {
    this.shown.update((n) => Math.min(n + BATCH, this.releases().length));
  }

  isOpen(version: string, index: number): boolean {
    return this.toggled()[version] ?? index < OPEN_BY_DEFAULT;
  }

  toggle(version: string, index: number): void {
    const open = this.isOpen(version, index);
    this.toggled.update((t) => ({ ...t, [version]: !open }));
  }

  /** `#v<version>`: load enough batches to reach it, open it and scroll to it. */
  private revealFragment(): void {
    const frag = this.route.snapshot.fragment;
    if (!frag || !frag.startsWith('v')) return;
    const version = frag.slice(1);
    const idx = this.releases().findIndex((r) => r.version === version);
    if (idx < 0) return;
    this.shown.set(Math.max(BATCH, Math.ceil((idx + 1) / BATCH) * BATCH));
    this.toggled.update((t) => ({ ...t, [version]: true }));
    if (typeof document === 'undefined') return;
    setTimeout(() => document.getElementById(frag)?.scrollIntoView({ block: 'start' }), 50);
  }

  /** Returns the standard-category kind (for tag color + i18n key), or null. */
  kind(category: string): KnownCategory | null {
    const first = category.trim().split(/[\s/]+/)[0]?.toLowerCase() ?? '';
    return (KNOWN_CATEGORIES as readonly string[]).includes(first) ? (first as KnownCategory) : null;
  }

  isApp(area: string): boolean {
    return APP_AREAS.has(area);
  }

  /** CHANGELOG dates are ISO (YYYY-MM-DD); parse for the ScDatePipe. */
  toDate(iso: string): Date | string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d;
  }
}
