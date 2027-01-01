import { ScPopupMotionDirective } from '../shared/popup-motion/sc-popup-motion.directive';
import { ScLaneDirective } from '../shell/lane/phone-lane';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { CodexDetail, CodexKind, CodexService, pickLocalizedDistinct, toLang } from './codex.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ammoClassNameFor } from './codex-equipped-stats';
import { weaponBallisticRows } from './codex-weapon-ballistics';
import { isEngineInternalStatLabel, statLabelI18nKey } from './detail/stat-labels';
import {
  CompareAttr,
  CompareColumn,
  CompareTableRow,
  buildCompareTable,
  classifyStatPurpose,
  cleanLocaleValue,
  collectCompareAttributes,
  groupCompareRows,
  humanizeClassName,
  rowHasDifferences,
} from './codex-format';
import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { CompareIconComponent } from './compare-icon.component';

interface PinnedRef {
  key: string;
  kind: CodexKind;
  className: string;
}

/**
 * Floating compare tray. Collapsed, it shows the pinned entities (max 4) as
 * removable chips. Expanded, it renders a real side-by-side stat table built
 * from each pinned entity's detail — the union of comparable attributes, with
 * empty cells where an entity has no value. Stays in sync via the CodexService
 * compare signal so pins survive navigation.
 */
@Component({
  selector: 'sc-codex-compare-tray',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScTooltipDirective, ScPopupComponent, ScActionDirective, ScPopupMotionDirective, CompareIconComponent, ScLaneDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (refs().length > 0) {
      <aside class="tray" [class.expanded]="open()" aria-live="polite" scLane="transient" [scLaneOff]="inDetailPage()">
        <!-- The popup family's rail (sc-popup): the compare mark, the same one the pin buttons carry. -->
        <span class="rail" aria-hidden="true"><sc-compare-icon [on]="true" /></span>
        <div class="main">
        <div class="bar">
          <span class="tray-label">{{ 'codex.compare.tray' | translate: { count: refs().length } }}</span>
          <ul class="chips">
            @for (r of refs(); track r.key) {
              <li class="chip">
                <a [routerLink]="['/codex', r.kind, r.className]" class="chip-link">{{ chipName(r) }}</a>
                <button type="button" class="chip-x" (click)="remove(r.key)"
                        [attr.aria-label]="'codex.compare.remove' | translate: { name: chipName(r) }"
                        [scTooltip]="'codex.compare.remove' | translate: { name: chipName(r) }" scTooltipTier="label">×</button>
              </li>
            }
          </ul>
          <span class="acts">
            @if (refs().length >= 2) {
              <button type="button" scAction class="toggle" [class.on]="open()" (click)="toggle()">
                {{ (open() ? 'codex.compare.close' : 'codex.compare.open') | translate }}
              </button>
            }
            <button type="button" scAction class="clear" (click)="clear()">{{ 'codex.compare.clear' | translate }}</button>
          </span>
        </div>

        @if (atLimit() && !rejectedKind()) {
          <p class="limit" role="status">{{ 'codex.compare.limit' | translate: { max: max } }}</p>
        }
        @if (rejectedKind(); as rk) {
          <p class="reject" role="status">
            {{ 'codex.compare.mixedKind' | translate: { kind: ('codex.kindSingular.' + rk) | translate } }}
          </p>
        }
        </div>
      </aside>

      @if (open() && refs().length >= 2) {
        <!-- Outside the aside on purpose: the tray is centred with a transform, which would
             make a fixed child position against the tray instead of the viewport. -->
        <sc-popup [closeBeside]="true" kind="large" [title]="'codex.compare.tray' | translate: { count: refs().length }"
                  [eyebrow]="'codex.kindSingular.' + refs()[0].kind | translate"
                  scPopupMotion="large" scPopupMotionPlate=".scp-frame" scPopupMotionRows=".cmp tbody tr" animate.leave="pm-out"
                  (closed)="open.set(false)">
          <div class="panel">
            @if (loading()) {
              <p class="muted">{{ 'codex.results.loading' | translate }}</p>
            } @else {
              <table class="cmp">
                <thead>
                <tr>
                  <th class="rowhead">{{ 'codex.compare.property' | translate }}</th>
                  @for (c of columns(); track c.key) {
                    <th>
                      <a [routerLink]="['/codex', c.kind, c.className]" class="col-link">{{ c.name }}</a>
                      <span class="col-kind">{{ ('codex.kindSingular.' + c.kind) | translate }}</span>
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (g of groupedRows(); track g.group) {
                  <tr class="grp">
                    <td [attr.colspan]="columns().length + 1">{{ ('codex.statGroup.' + g.group) | translate }}</td>
                  </tr>
                  @for (row of g.rows; track row.id) {
                    <tr>
                      <td class="rowhead">{{ row.labelKey ? (row.labelKey | translate) : row.label }}@if (row.lowerBetter) { <span class="lower" [scTooltip]="'codex.compare.lowerBetterHint' | translate" scTooltipTier="label"><span aria-hidden="true">↓</span><span class="sc-sr-only">{{ 'codex.compare.lowerBetterHint' | translate }}</span></span> }</td>
                      @for (v of row.values; track $index) {
                        <td [class.na]="v === null"
                            [class.best]="row.highlight[$index] === 'best'"
                            [class.worst]="row.highlight[$index] === 'worst'">
                          <span class="cell-val">{{ v === null ? '—' : v }}@if (row.highlight[$index] === 'best') { <span class="sc-sr-only"> ({{ 'codex.compare.best' | translate }})</span> } @else if (row.highlight[$index] === 'worst') { <span class="sc-sr-only"> ({{ 'codex.compare.worst' | translate }})</span> }</span>
                          @if (row.barPct[$index] !== null) {
                            <span class="delta-bar" aria-hidden="true"><span class="delta-fill" [style.width.%]="row.barPct[$index]"></span></span>
                          }
                        </td>
                      }
                    </tr>
                  }
                }
              </tbody>
              </table>
              @if (tableRows().length > 0) {
                <p class="legend">
                  <span class="lg best"><i aria-hidden="true"></i>{{ 'codex.compare.best' | translate }}</span>
                  <span class="lg worst"><i aria-hidden="true"></i>{{ 'codex.compare.worst' | translate }}</span>
                  <span class="lg"><span aria-hidden="true">↓</span> {{ 'codex.compare.lowerBetterHint' | translate }}</span>
                  @if (atLimit()) { <span class="lg">{{ 'codex.compare.limit' | translate: { max: max } }}</span> }
                </p>
              }
              @if (unread().length) {
                <p class="unread" role="alert">
                  <span>{{ 'codex.compare.loadFailed' | translate: { names: unreadNames() } }}</span>
                  <button type="button" scAction tier="secondary" class="retry" (click)="retry()">{{ 'codex.error.retry' | translate }}</button>
                </p>
              }
              @if (tableRows().length === 0 && (!unread().length || columns().length > 1)) {
                <p class="muted">{{ 'codex.compare.noCommon' | translate }}</p>
              } @else if (diffOnly() && groupedRows().length === 0) {
                <p class="muted">{{ 'codex.compare.noCommon' | translate }}</p>
              }
            }
          </div>
          <ng-container popupActions>
            <button scAction type="button" class="diff-toggle" [class.on]="diffOnly()" (click)="toggleDiffOnly()" [attr.aria-pressed]="diffOnly()">
              {{ 'codex.compare.diffOnly' | translate }}
            </button>
          </ng-container>
        </sc-popup>
      }
    }
  `,
  styles: [`
    .tray {
      position: fixed; left: var(--sc-mid, 50%); transform: translateX(-50%);
      /* Clear of the feedback launcher (--sc-fab-* in styles.scss): centred, the
         tray keeps the launcher's lane free on both sides so it never slides
         under the disc on a mid-width window, and it stands above the safe area.
         Its offset is the transient row of the phone bottom lane (styles.scss "PHONE BOTTOM LANE"):
         --sc-float-bottom on a wide window, above the docked fusion bar on a phone. */
      bottom: var(--sc-lane-transient-bottom); z-index: 40;
      max-width: min(var(--sc-ov-area), calc(100vw - 2 * var(--sc-fab-clear-inline)));
      /* The popup family's frame (sc-popup.scss .scp-frame): same radius, rule, fill and depth as the
         toasts at the right, so the floating surfaces read as one set. */
      display: flex; border-radius: 6px;
      border: 1px solid var(--sc-sub-rule, var(--sc-border));
      background: var(--sc-sub-fill, var(--sc-bg-1));
      box-shadow: 0 30px 80px color-mix(in srgb, var(--sc-depth, #000) 55%, transparent);
    }
    /* ds-ok: ship detail page frozen for this run - on the Codex detail page the tray keeps its old offset (and is not docked, scLaneOff). */
    :host-context(sc-codex-detail) .tray { bottom: var(--sc-float-bottom); }
    /* The narrow rail of a notice (36 px, kind colour, the mark centred on the bar); its own corners, so the tray needs no overflow clip. */
    .rail {
      flex: none; inline-size: 36px; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
      border-radius: 5px 0 0 5px; border-inline-end: 2px solid var(--sc-accent); color: var(--sc-accent);
      background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 28%, transparent), color-mix(in srgb, var(--sc-accent) 8%, transparent));
    }
    .main { flex: 1; min-inline-size: 0; }
    .acts { display: flex; gap: 8px; margin-inline-start: auto; }
    .toggle.on { color: var(--sc-accent); border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 16%, transparent); }
    /* A toggle with a fixed label (aria-pressed carries the state): the pressed look must be visible too. */
    .diff-toggle.on { color: var(--sc-accent); border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 16%, transparent); }
    .bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 12px 10px 14px; }
    .tray-label {
      font-family: var(--sc-font-display); font-size: max(0.74rem, var(--sc-fs-floor)); letter-spacing: 0.08em;
      text-transform: uppercase; color: var(--sc-accent); white-space: nowrap;
    }
    .chips { list-style: none; display: flex; gap: 6px; flex-wrap: wrap; margin: 0; padding: 0; }
    .chip {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 3px 4px 3px 10px; border-radius: 999px;
      background: var(--sc-bg-1); border: 1px solid var(--sc-border); font-size: max(0.76rem, var(--sc-fs-floor));
    }
    .chip-link { color: var(--sc-fg-0); text-decoration: none; max-width: 280px; /* overlay-size: exception — a chip label, not the tray box */ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip-link:hover { color: var(--sc-accent); }
    .chip-x { border: none; background: transparent; color: var(--sc-fg-2); cursor: pointer; font-size: 1.1rem; line-height: 1; padding: 0 var(--sc-space-1); border-radius: 50%;
      min-block-size: max(24px, var(--sc-tap-min)); min-inline-size: max(24px, var(--sc-tap-min)); }
    .chip-x:hover { color: var(--sc-accent); }
    .chip-link:focus-visible, .chip-x:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    .panel { min-width: 0; }
    .muted { color: var(--sc-fg-2); margin: 0; font-size: 0.84rem; }
    .unread { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2) var(--sc-space-3); margin: var(--sc-space-2) 0; color: var(--sc-fg-1); font-size: 0.84rem; }
    .cmp { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
    .cmp th, .cmp td { padding: 6px 10px; text-align: left; border-bottom: 1px solid color-mix(in srgb, var(--sc-border) 60%, transparent); white-space: nowrap; }
    .cmp thead th { position: sticky; top: 0; background: var(--sc-bg-2); }
    .cmp .rowhead { color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.04em; position: sticky; left: 0; background: var(--sc-bg-2); }
    .cmp tbody .rowhead { background: color-mix(in srgb, var(--sc-bg-1) 92%, transparent); }
    .col-link { display: block; color: var(--sc-accent); text-decoration: none; font-family: var(--sc-font-display); }
    .col-link:hover { text-decoration: underline; }
    .col-kind { display: block; font-size: max(0.62rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; color: var(--sc-fg-2); }
    .cmp td.na { color: var(--sc-fg-2); }
    .cmp td.best { color: var(--sc-success); font-weight: 500; background: color-mix(in srgb, var(--sc-success) 13%, transparent); }
    /* A worse comparison value is no error: warning tone, never danger. */
    .cmp td.worst { color: var(--sc-warning); background: color-mix(in srgb, var(--sc-warning) 10%, transparent); }
    .lower { margin-inline-start: 8px; color: var(--sc-accent); cursor: help; }
    .legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 12px 0 0; font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .lg { display: inline-flex; align-items: center; gap: 8px; }
    .lg i { inline-size: 12px; block-size: 12px; border-radius: 2px; border: 1px solid currentColor; }
    .lg.best { color: var(--sc-success); }
    .lg.best i { background: color-mix(in srgb, var(--sc-success) 30%, transparent); }
    .lg.worst { color: var(--sc-warning); }
    .lg.worst i { background: color-mix(in srgb, var(--sc-warning) 25%, transparent); }
    .limit { margin: 0; padding: 0 16px 12px; font-size: max(0.8125rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .cmp tr.grp td { padding-top: 12px; font-size: max(0.66rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.08em;
      color: var(--sc-accent); border-bottom: 1px solid color-mix(in srgb, var(--sc-accent) 30%, transparent); }
    .cell-val { display: block; }
    .delta-bar { display: block; margin-top: 3px; height: 3px; border-radius: 999px; background: var(--sc-bg-1);
      overflow: hidden; min-width: 56px; }
    .delta-fill { display: block; height: 100%; border-radius: 999px;
      background: color-mix(in srgb, var(--sc-accent) 65%, transparent); }
    td.best .delta-fill { background: #5fd698; }
    .reject { margin: 0; padding: 6px 14px 10px; font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-warning, #ffc14d); }

    /* Phone: collapsed, the tray runs from the left edge up to the launcher's
       lane instead of centring across it. The expanded comparison is an sc-popup. */
    @media (max-width: 720px) {
      /* The values are the point: names wrap in a narrow column, so two entries fit beside them. */
      .cmp th, .cmp td { padding-inline: 8px; }
      .cmp .rowhead { white-space: normal; overflow-wrap: anywhere; hyphens: auto; width: 116px; min-width: 116px; max-width: 116px; letter-spacing: 0; }
      .cmp thead th { white-space: normal; }
      .tray {
        left: var(--sc-toast-end, 16px); right: var(--sc-fab-clear-inline); transform: none;
        max-width: none;
      }
      /* Label, open and clear share the first row; the chips run in one
         sideways-scrolling row under it instead of stacking a 54px row each. */
      .bar { gap: 6px 8px; padding: 8px 10px; }
      /* Under the label on a narrow tray: the pills start at the text edge, not pushed to the far side. */
      .acts { margin-inline-start: 0; }
      .chips { order: 2; flex: 1 1 100%; flex-wrap: nowrap; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
      .chips::-webkit-scrollbar { display: none; }
      .chip { flex: 0 0 auto; padding-block: 0; }
      .chip-link { max-width: 160px; display: inline-flex; align-items: center; }
    }
  `],
})
export class CodexCompareTrayComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** On the Codex detail page the tray keeps its old offset and stays out of the phone bottom lane (page frozen for this run). */
  protected inDetailPage(): boolean {
    return this.host.closest('sc-codex-detail') !== null;
  }
  private readonly svc = inject(CodexService);
  private readonly t = inject(TranslateService);

  // Signal-tracked data language so OnPush column/chip names re-render on a
  // language switch instead of reading t.currentLang non-reactively. (#50)
  private readonly dataLang = signal(toLang(this.t.getCurrentLang()));

  readonly open = signal(false);
  readonly diffOnly = signal(false);
  /** One read per pin (null = read, nothing found): the chips need the names, the table the stats. */
  private readonly loaded = signal<ReadonlyMap<string, CodexDetail | null>>(new Map());
  /** Pins whose last read failed: the comparison names them and offers a retry; the next pin change or opening reads them again too. */
  private readonly failed = signal<ReadonlySet<string>>(new Set());
  private readonly pending = new Set<string>();
  /** The round each pinned gun fires, by pin key: damage and DPS are worked out from it, as on the gun's own page. */
  private readonly ammo = signal<ReadonlyMap<string, unknown>>(new Map());
  private readonly details = computed(() =>
    this.refs()
      .map((r) => this.loaded().get(r.key))
      .filter((d): d is CodexDetail => !!d),
  );
  /** Pinned entries the comparison has to go without. */
  readonly unread = computed(() => this.refs().filter((r) => this.failed().has(r.key)));
  readonly unreadNames = computed(() => this.unread().map((r) => this.chipName(r)).join(', '));
  readonly loading = computed(() => this.refs().some((r) => !this.loaded().has(r.key) && !this.failed().has(r.key)));

  /** The most entries the tray holds; pinning one more replaces the oldest. */
  readonly max = CodexService.COMPARE_MAX;
  readonly atLimit = computed(() => this.refs().length >= this.max);

  /** Like-for-like guard feedback from the service (kind already in the tray). */
  readonly rejectedKind = this.svc.compareRejectedKind;

  readonly refs = computed<PinnedRef[]>(() =>
    this.svc.compareKeys().map((key) => {
      const idx = key.indexOf(':');
      return {
        key,
        kind: key.slice(0, idx) as CodexKind,
        className: key.slice(idx + 1),
      };
    }),
  );

  constructor() {
    // Keep the data language in sync with UI language switches. (#50)
    this.t.onLangChange
      .pipe(takeUntilDestroyed())
      .subscribe((e) => this.dataLang.set(toLang(e.lang)));
    // Read each new pin once, already while the tray is collapsed: the chips show the real names
    // instead of raw class names, and opening the comparison needs no second round trip.
    // A read that failed is tried again whenever the pins change or the comparison opens.
    effect(() => {
      this.open();
      const known = untracked(this.loaded);
      for (const r of this.refs()) {
        if (known.has(r.key) || this.pending.has(r.key)) continue;
        void this.loadDetail(r);
      }
    });
  }

  private async loadDetail(r: PinnedRef): Promise<void> {
    this.pending.add(r.key);
    this.setFailed(r.key, false);
    try {
      const detail = await this.svc.getDetail(r.kind, r.className);
      const round = r.kind === 'weapon' && detail ? await this.readRound(detail) : null;
      if (round) this.ammo.update((m) => new Map(m).set(r.key, round.payload));
      this.loaded.update((m) => new Map(m).set(r.key, detail));
      // The gun is there, its damage is not: say so and offer the retry instead of a bare dash.
      if (round?.failed) this.setFailed(r.key, true);
    } catch {
      // Unreadable pin: its chip keeps the readable class name, the table leaves the column out and says so.
      this.setFailed(r.key, true);
    } finally {
      this.pending.delete(r.key);
    }
  }

  private async readRound(d: CodexDetail): Promise<{ payload: unknown; failed: boolean }> {
    const name = ammoClassNameFor(d.classNameSlug, d.payload);
    if (!name) return { payload: undefined, failed: false };
    const report = { failed: 0 };
    try {
      const found = await this.svc.getAmmoPayloads([name], report);
      return { payload: found.get(name), failed: report.failed > 0 };
    } catch {
      return { payload: undefined, failed: true };
    }
  }

  retry(): void {
    for (const r of this.unread()) if (!this.pending.has(r.key)) void this.loadDetail(r);
  }

  private setFailed(key: string, failed: boolean): void {
    if (untracked(this.failed).has(key) === failed) return;
    this.failed.update((s) => {
      const next = new Set(s);
      if (failed) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  readonly columns = computed<CompareColumn[]>(() =>
    this.details().map((d) => ({
      key: `${d.kind}:${d.classNameSlug}`,
      name: this.entityName(d),
      kind: d.kind,
      className: d.classNameSlug,
    })),
  );

  readonly tableRows = computed<CompareTableRow[]>(() => {
    const ds = this.details();
    if (ds.length < 2) return [];
    const perEntity = ds.map((d) => {
      // As on the entry's own page: no engine internals, and the field names in words of the app language.
      const attrs = collectCompareAttributes(
        { kind: d.kind, payload: d.payload, row: d.row, ports: d.ports },
        this.dataLang(),
      )
        .filter((a) => !a.label || !isEngineInternalStatLabel(a.label))
        .map((a) => (a.labelKey || !a.label ? a : { ...a, labelKey: statLabelI18nKey(a.label) }));
      return d.kind === 'weapon' ? this.withGunRows(d, attrs) : attrs;
    });
    return buildCompareTable(this.columns(), perEntity);
  });

  /** A gun's attributes with its class in words and the rows its own page adds: damage per shot, burst DPS, speed, range. */
  private withGunRows(d: CodexDetail, attrs: CompareAttr[]): CompareAttr[] {
    const out = attrs.map((a) => (a.id === 'weaponClass' ? { ...a, value: this.weaponClassName(a.value) } : a));
    const params = (d.payload as { weaponParams?: unknown } | undefined)?.weaponParams;
    for (const r of weaponBallisticRows(params, this.ammo().get(`${d.kind}:${d.classNameSlug}`))) {
      const id = 'wp_' + r.key;
      if (out.some((a) => a.id === id)) continue;
      out.push({
        id, labelKey: statLabelI18nKey(r.key), label: r.key, value: r.unit ? `${r.value} ${r.unit}` : r.value,
        group: classifyStatPurpose(r.key, r.unit),
      });
    }
    return out;
  }

  private weaponClassName(raw: string): string {
    const key = 'codex.weaponClass.' + raw;
    const text = this.t.instant(key) as string;
    return text === key ? raw : text;
  }

  /** Rows bucketed by purpose (same buckets as the detail view), diff-filtered. */
  readonly groupedRows = computed(() => {
    const rows = this.diffOnly() ? this.tableRows().filter(rowHasDifferences) : this.tableRows();
    return groupCompareRows(rows);
  });

  /** Entity name in the app language with EN fallback (UC-08, distinct-pick #50). */
  private entityName(d: CodexDetail): string {
    const p = d.payload as { name?: { de: string; en: string; key: string } } | undefined;
    const localized = p?.name ? pickLocalizedDistinct(p.name, this.dataLang()) : '';
    return localized || cleanLocaleValue(d.row['name_localized'] as string) || humanizeClassName(d.classNameSlug);
  }

  chipName(r: PinnedRef): string {
    const found = this.details().find((d) => d.kind === r.kind && d.classNameSlug === r.className);
    return found ? this.entityName(found) : humanizeClassName(r.className);
  }

  toggle(): void {
    this.open.update((v) => !v);
  }
  toggleDiffOnly(): void {
    this.diffOnly.update((v) => !v);
  }
  remove(key: string): void {
    this.svc.unpin(key);
  }
  clear(): void {
    this.svc.clearCompare();
    this.open.set(false);
  }
}
