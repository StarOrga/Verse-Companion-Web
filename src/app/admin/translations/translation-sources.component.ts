import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, OnInit, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { toErrorKey } from '../../core/describe-error';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { TranslationPass, TranslationSource, TranslationsService } from './translations.service';
import { SeedState, canImportSource, coverageText, jobErrorKey, passProgress, seedState, seedStateCounts } from './translations.logic';
import { TRANSLATIONS_TAB_STYLES } from './translations-shared.styles';

/** How often the list of background passes is read again while one is running. */
const PASS_POLL_MS = 5000;

/**
 * Quellen tab: community packs with licence, status, coverage and last sync.
 * Import / sync / learn only start a background pass in the orchestrator (it runs
 * in slices); the passes block below the table shows where each one stands. Import
 * is only enabled once the licence is clear (licensed / permitted).
 */
@Component({
  selector: 'sc-translation-sources',
  standalone: true,
  imports: [TranslatePipe, ScDatePipe, ScActionDirective, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sc-card block">
      <div class="block-head">
        <h2>{{ 'admin.translations.sources.title' | translate }}</h2>
        <button scAction type="button" [busy]="busyKey() === 'sync'" [disabled]="busy()" (click)="sync()">
          {{ 'admin.translations.sources.syncAll' | translate }}
        </button>
      </div>
      <p class="hint">{{ 'admin.translations.sources.intro' | translate }}</p>

      @if (error()) {
        <div class="state error" role="alert">
          <p>{{ error()! | translate }}</p>
          <button scAction type="button" (click)="load()">{{ 'admin.translations.retry' | translate }}</button>
        </div>
      } @else if (loading()) {
        <p class="hint" role="status">{{ 'admin.translations.loading' | translate }}</p>
      } @else if (sources().length === 0) {
        <p class="hint">{{ 'admin.translations.sources.empty' | translate }}</p>
      } @else {
        <div class="seed-summary" role="status" data-test="seed-summary">
          <strong [class.all-current]="counts().current === sources().length">
            {{ 'admin.translations.sources.seed.summary' | translate: { current: counts().current, total: sources().length } }}
          </strong>
          @for (k of summaryStates; track k) {
            @if (counts()[k] > 0) {
              <span [class]="seedPillClass(k)">{{ 'admin.translations.sources.seed.count.' + k | translate: { n: counts()[k] } }}</span>
            }
          }
        </div>
        <div class="sc-table-scroll">
          <table class="src">
            <thead>
              <tr>
                <th>{{ 'admin.translations.sources.cols.lang' | translate }}</th>
                <th>{{ 'admin.translations.sources.cols.name' | translate }}</th>
                <th>{{ 'admin.translations.sources.cols.license' | translate }}</th>
                <th>{{ 'admin.translations.sources.cols.status' | translate }}</th>
                <th class="num">{{ 'admin.translations.sources.cols.coverage' | translate }}</th>
                <th>{{ 'admin.translations.sources.cols.seed' | translate }}</th>
                <th>{{ 'admin.translations.sources.cols.folder' | translate }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (s of sources(); track s.id) {
                <tr>
                  <td>{{ s.lang }}</td>
                  <td>{{ s.name }}</td>
                  <td>
                    {{ s.license ?? '—' }}
                    <span class="hint">{{ 'admin.translations.sources.kinds.' + s.license_kind | translate }}</span>
                  </td>
                  <td>
                    <span class="pill" [class.ok]="canImport(s.status)" [class.warn]="s.status === 'awaiting_permission'" [class.bad]="s.status === 'refused'">
                      {{ 'admin.translations.sources.status.' + s.status | translate }}
                    </span>
                  </td>
                  <td class="num">{{ coverage(s) === null ? '—' : coverage(s) + ' %' }}</td>
                  <td class="seed" [attr.data-seed]="seed(s)">
                    <span [class]="seedPillClass(seed(s))" tabindex="0"
                          [scTooltip]="'admin.translations.sources.seed.hint.' + seed(s) | translate" scTooltipTier="info">
                      {{ 'admin.translations.sources.seed.state.' + seed(s) | translate }}@if (seed(s) === 'running' && runningProgress(s) !== null) { · {{ runningProgress(s) }} % }
                    </span>
                    <span class="when">
                      @if (s.last_synced_at) {
                        {{ 'admin.translations.sources.seed.importedAt' | translate: { when: (s.last_synced_at | scDate: 'datetime') } }}
                      } @else {
                        {{ 'admin.translations.sources.seed.neverImported' | translate }}
                      }
                    </span>
                  </td>
                  <td class="mono nowrap">{{ s.game_folder ?? '—' }}</td>
                  <td>
                    <div class="actions">
                      <span class="tip-wrap"
                            [scTooltip]="!canImport(s.status) ? ('admin.translations.sources.importLocked' | translate)
                              : importing(s) ? ('admin.translations.sources.importRunning' | translate) : ''"
                            scTooltipTier="label" [scTooltipDisabled]="canImport(s.status) && !importing(s)">
                        <button scAction type="button" [busy]="busyKey() === 'import:' + s.id || importing(s)"
                                [disabled]="busy() || !canImport(s.status) || importing(s)" (click)="importSeed(s)">
                          {{ 'admin.translations.sources.import' | translate }}
                        </button>
                      </span>
                      <button scAction type="button" [busy]="busyKey() === 'learn:' + s.id" [disabled]="busy()" (click)="learn(s)">
                        {{ 'admin.translations.sources.learn' | translate }}
                      </button>
                      <button scAction type="button" [busy]="busyKey() === 'draft:' + s.id" [disabled]="busy()" (click)="draft(s)">
                        {{ 'admin.translations.sources.draft' | translate }}
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    @if (flash(); as f) {
      <p class="flash" [class.err]="f.err" role="status">{{ f.key | translate: f.params }}</p>
    }

    <section class="sc-card block" data-test="passes">
      <div class="block-head">
        <h2>{{ 'admin.translations.passes.title' | translate }}</h2>
      </div>
      <p class="hint">{{ 'admin.translations.passes.intro' | translate }}</p>
      @if (passError()) {
        <div class="state error" role="alert">
          <p>{{ passError()! | translate }}</p>
          <button scAction type="button" (click)="loadPasses()">{{ 'admin.translations.retry' | translate }}</button>
        </div>
      } @else if (passes().length === 0) {
        <p class="hint" data-test="passes-empty">{{ 'admin.translations.passes.empty' | translate }}</p>
      } @else {
        <div class="sc-table-scroll">
          <table class="src">
            <thead>
              <tr>
                <th>{{ 'admin.translations.passes.cols.kind' | translate }}</th>
                <th>{{ 'admin.translations.passes.cols.lang' | translate }}</th>
                <th>{{ 'admin.translations.passes.cols.source' | translate }}</th>
                <th>{{ 'admin.translations.passes.cols.state' | translate }}</th>
                <th>{{ 'admin.translations.passes.cols.updated' | translate }}</th>
              </tr>
            </thead>
            <tbody>
              @for (p of passes(); track p.id) {
                <tr>
                  <td>{{ 'admin.translations.passes.kinds.' + p.kind | translate }}</td>
                  <td>{{ p.lang }}</td>
                  <td>{{ p.source_id ?? '—' }}</td>
                  <td>
                    <span class="pill" [class.ok]="p.status === 'done'" [class.warn]="p.status === 'open'" [class.bad]="p.status === 'failed'">
                      {{ 'admin.translations.passes.status.' + p.status | translate }}
                    </span>
                    @if (p.status === 'open') {
                      <span class="hint">
                        {{ 'admin.translations.passes.phases.' + p.phase | translate }}@if (progress(p) !== null) { · {{ progress(p) }} % }
                      </span>
                    } @else if (p.status === 'failed') {
                      <span class="hint">{{ errorKey(p.error) | translate }}</span>
                    }
                  </td>
                  <td>{{ p.updated_at | scDate: 'datetime' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: [
    TRANSLATIONS_TAB_STYLES,
    `
      .src { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
      .src th, .src td { text-align: start; padding: var(--sc-space-2) var(--sc-space-3); border-bottom: 1px solid var(--sc-border); vertical-align: middle; }
      .src .num { text-align: end; font-variant-numeric: tabular-nums; }
      .src .nowrap { white-space: nowrap; }
      /* A flex box inside the cell, never on the <td>: a flex td stops being a table cell,
         so it lost the row's height and borders and its buttons were cut off (#519). */
      .src .actions { display: flex; gap: var(--sc-space-2); flex-wrap: wrap; }
      .src .actions > *, .src .actions .tip-wrap > * { white-space: nowrap; }
      .src .pill + .hint { margin-inline-start: var(--sc-space-2); }
      /* #520: the seed state per source reads at a glance; the date sits under it. */
      .src td.seed { min-width: 150px; }
      .src td.seed .when { display: block; margin-top: var(--sc-space-1); color: var(--sc-fg-2); font-size: 0.8125rem; white-space: nowrap; }
      .pill.good { border-color: var(--sc-success); color: var(--sc-success); }
      .pill.muted { color: var(--sc-fg-2); }
      .seed-summary { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2); }
      .seed-summary strong { margin-inline-end: var(--sc-space-2); font-size: 0.95rem; color: var(--sc-warning); }
      .seed-summary strong.all-current { color: var(--sc-success); }
    `,
  ],
})
export class TranslationSourcesComponent implements OnInit {
  private readonly svc = inject(TranslationsService);
  private readonly confirmSvc = inject(ScConfirmService);
  private readonly zone = inject(NgZone);

  readonly sources = signal<TranslationSource[]>([]);
  readonly passes = signal<TranslationPass[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly passError = signal<string | null>(null);
  readonly busyKey = signal<string | null>(null);
  readonly flash = signal<{ key: string; params?: Record<string, unknown>; err: boolean } | null>(null);

  /** Sources with a seed pass that is still open: their import button stays busy until the pass ends, also after a reload. */
  private readonly importingIds = computed(
    () => new Set(this.passes().filter((p) => p.kind === 'seed' && p.status === 'open' && p.source_id).map((p) => p.source_id!)),
  );
  readonly importing = (s: TranslationSource) => this.importingIds().has(s.id);

  /** Seed state per source id, from the source row and the passes read alongside it. */
  private readonly seedStates = computed(() => {
    const passes = this.passes();
    return new Map(this.sources().map((s) => [s.id, seedState(s, passes)] as const));
  });
  readonly seed = (s: TranslationSource): SeedState => this.seedStates().get(s.id) ?? 'never';
  readonly counts = computed(() => seedStateCounts([...this.seedStates().values()]));
  /** States named next to the "x of y current" line when any source is in them. */
  readonly summaryStates: readonly SeedState[] = ['running', 'failed', 'never', 'manual', 'locked'];
  readonly runningProgress = (s: TranslationSource): number | null => {
    const p = this.passes().find((x) => x.kind === 'seed' && x.status === 'open' && x.source_id === s.id);
    return p ? passProgress(p) : null;
  };
  seedPillClass(state: SeedState): string {
    switch (state) {
      case 'current': return 'pill good';
      case 'running': return 'pill ok';
      case 'failed': return 'pill bad';
      case 'never':
      case 'manual': return 'pill warn';
      default: return 'pill muted';
    }
  }

  readonly canImport = canImportSource;
  readonly coverage = (s: TranslationSource) => coverageText(s.coverage);
  readonly progress = passProgress;
  readonly errorKey = (code: string | null) => jobErrorKey(code) ?? 'admin.translations.jobErrors.unknown';
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Number of the newest read; an answer to an older one, or one that arrives after the destroy, sets no timer. */
  private readSeq = 0;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.stopPolling();
    });
  }

  busy(): boolean {
    return this.busyKey() !== null;
  }

  ngOnInit(): void {
    void this.load();
    void this.loadPasses();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.sources.set(await this.svc.listSources());
    } catch (e) {
      this.error.set(toErrorKey('admin-translations', 'sources-load', e));
    } finally {
      this.loading.set(false);
    }
  }

  /** Reads the passes; while one runs it is read again every few seconds, and a finished import refreshes the sources. */
  async loadPasses(): Promise<void> {
    this.stopPolling();
    const wasOpen = new Set(this.passes().filter((p) => p.status === 'open' && p.kind === 'seed').map((p) => p.id));
    const seq = ++this.readSeq;
    try {
      const rows = await this.svc.listPasses();
      if (this.destroyed || seq !== this.readSeq) return;
      this.passes.set(rows);
      this.passError.set(null);
      if (rows.some((p) => wasOpen.has(p.id) && p.status !== 'open')) void this.load();
      // Outside the zone: a timer inside it would keep the app from ever becoming stable.
      if (rows.some((p) => p.status === 'open')) {
        this.zone.runOutsideAngular(() => {
          this.timer = setTimeout(() => this.zone.run(() => void this.loadPasses()), PASS_POLL_MS);
        });
      }
    } catch (e) {
      if (this.destroyed || seq !== this.readSeq) return;
      this.passError.set(toErrorKey('admin-translations', 'passes-load', e));
    }
  }

  private stopPolling(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run<T>(busyKey: string, op: string, fn: () => Promise<T>, done: (r: T) => void | Promise<void>): Promise<void> {
    this.busyKey.set(busyKey);
    this.flash.set(null);
    try {
      await done(await fn());
    } catch (e) {
      const code = (e as { code?: string })?.code;
      const key = code?.startsWith('translate.') ? jobErrorKey(code) : null;
      this.flash.set({ key: key ?? toErrorKey('admin-translations', op, e), err: true });
    } finally {
      this.busyKey.set(null);
    }
  }

  async importSeed(s: TranslationSource): Promise<void> {
    if (!canImportSource(s.status) || this.importing(s)) return;
    const ok = await this.confirmSvc.confirm({
      titleKey: 'admin.translations.sources.importTitle',
      messageKey: 'admin.translations.sources.importText',
      params: { name: s.name, lang: s.lang },
      confirmKey: 'admin.translations.sources.import',
    });
    if (!ok) return;
    await this.run(
      'import:' + s.id,
      'import-seed',
      () => this.svc.importSeed(s.id),
      () => {
        this.flash.set({ key: 'admin.translations.sources.importStarted', params: { name: s.name }, err: false });
        // Awaited: the button stays busy until the new pass is read, so it never flickers clickable in between.
        return this.loadPasses();
      },
    );
  }

  async sync(): Promise<void> {
    const ok = await this.confirmSvc.confirm({
      titleKey: 'admin.translations.sources.syncTitle',
      messageKey: 'admin.translations.sources.syncText',
      confirmKey: 'admin.translations.sources.syncAll',
    });
    if (!ok) return;
    await this.run(
      'sync',
      'sync-sources',
      () => this.svc.syncSources(),
      (r) => {
        const errors = Array.isArray(r.errors) ? r.errors.length : Number(r.errors) || 0;
        this.flash.set({ key: 'admin.translations.sources.synced', params: { checked: r.checked, changed: r.changed, errors }, err: false });
        void this.loadPasses();
      },
    );
  }

  async learn(s: TranslationSource): Promise<void> {
    const ok = await this.confirmSvc.confirm({
      titleKey: 'admin.translations.sources.learnTitle',
      messageKey: 'admin.translations.sources.learnText',
      params: { lang: s.lang },
      confirmKey: 'admin.translations.sources.learn',
    });
    if (!ok) return;
    await this.run(
      'learn:' + s.id,
      'learn',
      () => this.svc.learn(s.lang),
      () => {
        this.flash.set({ key: 'admin.translations.sources.learnStarted', params: { lang: s.lang }, err: false });
        void this.loadPasses();
      },
    );
  }

  async draft(s: TranslationSource): Promise<void> {
    await this.run(
      'draft:' + s.id,
      'draft-outreach',
      () => this.svc.draftOutreach(s.id),
      () => this.flash.set({ key: 'admin.translations.sources.drafted', params: { name: s.name }, err: false }),
    );
  }
}
