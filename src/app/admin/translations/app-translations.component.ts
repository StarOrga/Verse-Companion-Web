import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { toErrorKey } from '../../core/describe-error';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { AppStringsService } from './app-strings.service';
import {
  APP_TARGET_LANGS,
  AppCoverage,
  AppProduct,
  AppTranslationRow,
  PRODUCT_FORMAT,
  PRODUCT_PATH,
  appCoverage,
  appSlices,
  exportFileName,
  exportTable,
  flattenTable,
  repoFile,
} from './app-translations.logic';
import { jobErrorKey, spendPercent } from './translations.logic';
import { TranslationsService } from './translations.service';

interface Run {
  lang: string;
  done: number;
  total: number;
}

/**
 * One of our own apps on /admin/translations (admin feedback #522): its English table as the source,
 * coverage per language (shipped file + AI rows waiting for export), an AI run per language and the
 * export of the merged file. No community or CIG sources; the spend counts against the one monthly cap.
 */
@Component({
  selector: 'sc-app-translations',
  standalone: true,
  imports: [TranslatePipe, ScActionDirective, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (format() === 'none') {
      <section class="sc-card block" data-test="app-no-table">
        <h2>{{ 'admin.translations.apps.product.' + product() | translate }}</h2>
        <p class="hint">{{ 'admin.translations.apps.noTable' | translate: { path: path() } }}</p>
      </section>
    } @else if (loadError()) {
      <div class="sc-card state error" role="alert">
        <p>{{ loadError()! | translate }}</p>
        <button type="button" scAction tier="secondary" (click)="load()">{{ 'admin.translations.retry' | translate }}</button>
      </div>
    } @else if (loading()) {
      <div class="sc-card state" role="status">{{ 'admin.translations.loading' | translate }}</div>
    } @else {
      <section class="sc-card block">
        <div class="head">
          <h2>{{ 'admin.translations.apps.product.' + product() | translate }}</h2>
          <span class="hint">{{ 'admin.translations.apps.source' | translate: { count: total(), path: path() } }}</span>
        </div>
        <div class="spend">
          <div class="spend-line">
            <span>{{ 'admin.translations.apps.spendShared' | translate }}</span>
            <strong>{{ spend().toFixed(2) }} $ / {{ cap().toFixed(2) }} $</strong>
          </div>
          <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="spendPct()">
            <i [style.width.%]="spendPct()" [class.hot]="spendPct() >= 90"></i>
          </div>
          @if (!enabled()) {
            <p class="hint">{{ 'admin.translations.apps.disabled' | translate }}</p>
          }
        </div>
        @if (flash(); as f) {
          <p class="flash" [class.err]="f.kind === 'error'" role="status">{{ f.key | translate: f.params }}</p>
        }
        <ul class="langs" role="list">
          @for (c of coverage(); track c.lang) {
            <li class="lang" [attr.data-test]="'app-lang-' + c.lang">
              <span class="code">{{ c.lang }}</span>
              <span class="cov" tabindex="0"
                    [scTooltip]="'admin.translations.apps.coverageDetail' | translate: { shipped: c.shipped, pending: c.pending, missing: c.missing, total: c.total }"
                    scTooltipTier="info">
                <span class="cov-bar" role="meter" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="c.pct"
                      [attr.aria-label]="'admin.translations.languages.coverage.label' | translate: { lang: c.lang }">
                  <i [style.width.%]="c.pct" [class.full]="c.missing === 0"></i>
                </span>
                <span class="cov-pct">{{ 'admin.translations.languages.coverage.value' | translate: { pct: c.pct } }}</span>
              </span>
              @if (c.pending) {
                <span class="note">{{ 'admin.translations.apps.pending' | translate: { count: c.pending } }}</span>
              }
              <span class="grow"></span>
              @if (run()?.lang === c.lang) {
                <span class="note" role="status">{{ 'admin.translations.apps.running' | translate: { done: run()!.done, total: run()!.total } }}</span>
              } @else if (c.missing) {
                <button type="button" scAction tier="secondary" [disabled]="!!run() || !enabled()" (click)="translate(c)">
                  {{ 'admin.translations.apps.run' | translate: { count: c.missing } }}
                </button>
              }
              @if (c.pending) {
                <button type="button" scAction tier="secondary" [disabled]="!!run()" (click)="download(c.lang)"
                        [scTooltip]="'admin.translations.apps.exportHint' | translate: { path: fileOf(c.lang) }" scTooltipTier="info">
                  {{ 'admin.translations.apps.export' | translate }}
                </button>
              }
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: [
    `
      :host { display: block; }
      .block { display: grid; gap: var(--sc-space-4); margin-bottom: var(--sc-space-4); }
      .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sc-space-2) var(--sc-space-4); }
      h2 { margin: 0; font-size: 1.05rem; }
      .hint { margin: 0; color: var(--sc-fg-2); font-size: 0.88rem; }
      .state { display: grid; gap: var(--sc-space-3); justify-items: start; }
      .state.error { border-color: var(--sc-danger); }
      .flash { margin: 0; color: var(--sc-success, var(--sc-accent)); }
      .flash.err { color: var(--sc-danger); }
      .spend { display: grid; gap: var(--sc-space-2); }
      .spend-line { display: flex; justify-content: space-between; gap: var(--sc-space-3); flex-wrap: wrap; }
      .bar { height: 8px; border-radius: 4px; background: var(--sc-bg-0); overflow: hidden; }
      .bar i { display: block; height: 100%; background: var(--sc-accent); }
      .bar i.hot { background: var(--sc-warning); }
      .langs { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sc-space-2); }
      .lang { display: flex; align-items: center; gap: var(--sc-space-3); flex-wrap: wrap;
        padding: var(--sc-space-2) 0; border-bottom: 1px solid var(--sc-border); }
      .code { font-weight: 600; min-width: 4.5em; }
      .grow { flex: 1 1 auto; }
      .cov { display: inline-flex; align-items: center; gap: var(--sc-space-2); min-width: 9rem; flex: 0 1 14rem; border-radius: 4px; }
      .cov-bar { flex: 1 1 auto; height: 6px; border-radius: 4px; background: var(--sc-bg-0); overflow: hidden; border: 1px solid var(--sc-border); }
      .cov-bar i { display: block; height: 100%; background: var(--sc-accent); }
      .cov-bar i.full { background: var(--sc-success, var(--sc-accent)); }
      .cov-pct { font-size: 0.85rem; color: var(--sc-fg-1); font-variant-numeric: tabular-nums; min-width: 4.5ch; text-align: end; }
      .note { color: var(--sc-fg-2); font-size: 0.85rem; font-variant-numeric: tabular-nums; }
    `,
  ],
})
export class AppTranslationsComponent {
  private readonly svc = inject(TranslationsService);
  private readonly strings = inject(AppStringsService);
  private readonly confirmSvc = inject(ScConfirmService);

  readonly product = input.required<AppProduct>();
  readonly format = computed(() => PRODUCT_FORMAT[this.product()]);
  readonly path = computed(() => PRODUCT_PATH[this.product()]);

  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly flash = signal<{ kind: 'ok' | 'error'; key: string; params?: Record<string, unknown> } | null>(null);
  /** One run per product: it goes on when the page switches to another one, and shows again on the way back. */
  private readonly runs = signal<Partial<Record<AppProduct, Run>>>({});
  readonly run = computed<Run | null>(() => this.runs()[this.product()] ?? null);
  /** Counts the loads, so a slow answer never lands on a page that has moved on. */
  private loadSeq = 0;

  private readonly enRaw = signal<unknown>(null);
  private readonly en = signal<Record<string, string>>({});
  private readonly shipped = signal<Record<string, { raw: unknown; flat: Record<string, string> }>>({});
  private readonly rows = signal<AppTranslationRow[]>([]);
  readonly spend = signal(0);
  readonly cap = signal(0);
  readonly enabled = signal(false);
  readonly spendPct = computed(() => spendPercent(this.spend(), this.cap()));
  readonly total = computed(() => Object.values(this.en()).filter((v) => v.trim()).length);
  readonly coverage = computed<AppCoverage[]>(() =>
    APP_TARGET_LANGS.map((l) => appCoverage(l, this.en(), this.shipped()[l]?.flat ?? {}, this.rows())),
  );

  constructor() {
    effect(() => {
      this.product();
      untracked(() => void this.load());
    });
  }

  fileOf(lang: string): string {
    return repoFile(this.product(), lang);
  }

  async load(): Promise<void> {
    const seq = ++this.loadSeq;
    const product = this.product();
    const format = PRODUCT_FORMAT[product];
    if (format === 'none') return;
    this.loading.set(true);
    this.loadError.set(null);
    this.flash.set(null);
    try {
      const [enRaw, tables, rows, settings, spend] = await Promise.all([
        this.strings.load(product, 'en'),
        Promise.all(APP_TARGET_LANGS.map((l) => this.strings.load(product, l))),
        this.svc.listAppTranslations(product),
        this.svc.getSettings(),
        this.svc.monthSpend(),
      ]);
      if (seq !== this.loadSeq) return;
      this.enRaw.set(enRaw);
      this.en.set(flattenTable(format, enRaw));
      const shipped: Record<string, { raw: unknown; flat: Record<string, string> }> = {};
      APP_TARGET_LANGS.forEach((l, i) => (shipped[l] = { raw: tables[i], flat: flattenTable(format, tables[i]) }));
      this.shipped.set(shipped);
      this.rows.set(rows);
      this.cap.set(settings.monthly_cap_usd);
      this.enabled.set(settings.enabled);
      this.spend.set(spend);
    } catch (e) {
      const key = toErrorKey('admin-translations', 'load-app', e);
      if (seq === this.loadSeq) this.loadError.set(key);
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  /**
   * Sends the missing strings of one language in slices; stops at the first refusal (cap, kill switch).
   * Everything the run needs is taken before the first wait, and its result lands on the page only while
   * its own product is in view: the rows of one product must never stand in for another's.
   */
  async translate(c: AppCoverage): Promise<void> {
    const product = this.product();
    const slices = appSlices(c.missingKeys, this.en());
    const inView = () => product === this.product();
    const ok = await this.confirmSvc.confirm({
      titleKey: 'admin.translations.apps.runTitle',
      messageKey: 'admin.translations.apps.runText',
      params: { lang: c.lang, count: c.missing },
      confirmKey: 'admin.translations.apps.runConfirm',
    });
    if (!ok || !inView()) return;
    let accepted = 0;
    let rejected = 0;
    let done = 0;
    const setRun = (run: Run | undefined) => this.runs.update((all) => ({ ...all, [product]: run }));
    let result: { kind: 'ok' | 'error'; key: string; params?: Record<string, unknown> };
    this.flash.set(null);
    setRun({ lang: c.lang, done, total: c.missing });
    try {
      for (const slice of slices) {
        const r = await this.svc.appTranslate(product, c.lang, slice);
        accepted += r.accepted;
        rejected += r.rejected.length;
        done += slice.length;
        // The month's spend is shared by every product, so it counts wherever the page is.
        this.spend.update((s) => s + (r.usd ?? 0));
        setRun({ lang: c.lang, done, total: c.missing });
      }
      result = { kind: 'ok', key: 'admin.translations.apps.runDone', params: { accepted, rejected } };
    } catch (e) {
      const code = (e as { code?: string })?.code;
      result = { kind: 'error', key: (code && jobErrorKey(code)) || toErrorKey('admin-translations', 'app-translate', e) };
    }
    setRun(undefined);
    if (!inView()) return; // the next load of this product reads its rows
    this.flash.set(result);
    try {
      const rows = await this.svc.listAppTranslations(product);
      if (inView()) this.rows.set(rows);
    } catch (e) {
      const key = toErrorKey('admin-translations', 'load-app', e);
      if (inView()) this.flash.set({ kind: 'error', key });
    }
  }

  /** The shipped file of the language with the AI rows merged in, as a download that replaces the repo file. */
  download(lang: string): void {
    const product = this.product();
    const data = exportTable(PRODUCT_FORMAT[product], lang, this.shipped()[lang]?.raw ?? null, this.en(), this.rows(), this.enRaw());
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName(product, lang);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
