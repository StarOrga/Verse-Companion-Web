import { logWarn } from '../core/log';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { CodexListRow, CodexService } from '../codex/codex.service';
import { AnalyticsService } from '../core/analytics.service';
import { HangarService } from './hangar.service';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ScActionDirective } from '../shared/action/sc-action.directive';

/**
 * Hangar import from a user-provided export file (#136, option 3).
 *
 * Reads a Hangar Transfer Format JSON export (docs.starcitizen.fans — the
 * format HangarXPLOR and friends emit: the user runs the export themselves
 * in their browser). We NEVER touch RSI credentials or scrape the RSI
 * account — the file is the only input. Entries are matched to the codex
 * catalog (exact ship_code first, name search as fuzzy fallback), previewed
 * with their match state, and only user-confirmed rows are added.
 *
 * The same matching + confirm UI is reused for the browser-extension handover
 * (`preloadedRows`, see browser-extension/README.md): the extension emits rows
 * in the same shape, so there is exactly one import code path.
 */
interface ImportEntry {
  /** display name from the file (core `name` = ship type) */
  sourceName: string;
  /** user's nickname from `ship_name` when it differs from the type name */
  customName: string | null;
  /** raw ship_code from the file, if any */
  shipCode: string | null;
  match: CodexListRow | null;
  matchKind: 'exact' | 'fuzzy' | null;
  alreadyInHangar: boolean;
  selected: boolean;
  /** the last import run could not save this row; it stays selected for a retry */
  failed: boolean;
  /** hangar id once the ship is saved but its nickname is not: a retry only writes the name */
  savedId: string | null;
}

const MAX_ENTRIES = 200;

@Component({
  selector: 'sc-hangar-import',
  standalone: true,
  imports: [TranslatePipe, RouterLink, ScTooltipDirective, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="import sc-card"
         [class.drag]="dragActive()"
         [class.embedded]="embedded()"
         (dragover)="onDragOver($event)"
         (dragleave)="dragActive.set(false)"
         (drop)="onDrop($event)">
      @if (!embedded()) {
        <div class="head">
          <h3>{{ 'hangar.import.title' | translate }}</h3>
          <button type="button" class="close" (click)="closed.emit()"
                  [attr.aria-label]="'hangar.import.close' | translate"
                  [scTooltip]="'hangar.import.close' | translate">✕</button>
        </div>
        <p class="hint">{{ 'hangar.import.hint' | translate }}</p>
        <!-- Discovery: the extension is the no-file path to the same screen -->
        <p class="hint">
          <a routerLink="/apps/extension">{{ 'extension.hangarHint' | translate }}</a>
        </p>
      }

      @if (entries().length === 0 && !embedded()) {
        <div class="pick">
          <button type="button" scAction tier="secondary" (click)="fileInput.click()" [disabled]="parsing()">
            {{ (parsing() ? 'hangar.import.parsing' : 'hangar.import.pickFile') | translate }}
          </button>
          <span class="pick-hint">{{ 'hangar.import.dropHint' | translate }}</span>
        </div>
      }
      @if (embedded() && parsing()) {
        <p class="hint">{{ 'hangar.import.parsing' | translate }}</p>
      }
      <input #fileInput type="file" accept=".json,application/json" hidden
             (change)="onFileInput($event)" />

      @if (parseError(); as err) {
        <div class="err">{{ err | translate }}</div>
      }

      @if (entries().length > 0) {
        <div class="summary-row">
          <span>{{ 'hangar.import.matched' | translate: { matched: matchedCount(), total: entries().length } }}</span>
          @if (!embedded()) {
            <button type="button" scAction tier="secondary" (click)="reset()">{{ 'hangar.import.chooseOther' | translate }}</button>
          }
        </div>
        <ul class="rows">
          @for (e of entries(); track $index) {
            <li class="row" [class.disabled]="!e.match || e.alreadyInHangar">
              <label>
                <input type="checkbox"
                       [checked]="e.selected"
                       [disabled]="!e.match || e.alreadyInHangar"
                       (change)="toggle($index)" />
                <span class="src">{{ e.sourceName }}</span>
                @if (e.customName) { <span class="nick">„{{ e.customName }}"</span> }
              </label>
              <span class="state">
                @if (e.failed) {
                  <span class="badge miss">{{ 'hangar.import.failed' | translate }}</span>
                } @else if (e.alreadyInHangar) {
                  <span class="badge muted">{{ 'hangar.add.already' | translate }}</span>
                } @else if (e.match && e.matchKind === 'exact') {
                  <span class="badge ok">{{ 'hangar.import.exact' | translate }}</span>
                } @else if (e.match) {
                  <span class="badge fuzzy">{{ 'hangar.import.fuzzy' | translate: { name: matchName(e) } }}</span>
                } @else {
                  <span class="badge miss">{{ 'hangar.import.noMatch' | translate }}</span>
                }
              </span>
            </li>
          }
        </ul>
        @if (failedCount() > 0 && !importing()) {
          <div class="err" role="alert">{{ 'hangar.import.errSave' | translate: { count: failedCount() } }}</div>
        }
        <div class="actions">
          <button type="button" scAction tier="primary"
                  [disabled]="selectedCount() === 0 || importing()"
                  (click)="runImport()">
            {{ (importing() ? 'hangar.import.importing' : failedCount() > 0 ? 'hangar.import.retry' : 'hangar.import.confirm') | translate: { count: selectedCount() } }}
          </button>
          @if (doneCount() > 0) {
            <span class="done-note">{{ 'hangar.import.done' | translate: { count: doneCount() } }}</span>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .import { display: flex; flex-direction: column; gap: 10px; border-color: var(--sc-accent); }
    .import.embedded { border: 0; background: transparent; padding: 0; }
    .import.drag { background: color-mix(in srgb, var(--sc-accent) 8%, var(--sc-bg-1)); }
    .head { display: flex; justify-content: space-between; align-items: center; }
    .head h3 { margin: 0; font-size: 0.95rem; font-family: var(--sc-font-display); letter-spacing: 0.04em; }
    .close {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: max(36px, var(--sc-tap-min)); min-height: max(36px, var(--sc-tap-min));
      background: transparent; border: 0; border-radius: 6px; color: var(--sc-fg-2); cursor: pointer;
    }
    .close:hover { color: var(--sc-fg-0); }
    .hint { color: var(--sc-fg-2); font-size: 0.8rem; margin: 0; line-height: 1.5; }
    .pick { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .pick-hint { color: var(--sc-fg-2); font-size: max(0.75rem, var(--sc-fs-floor)); }
    .err { color: var(--sc-danger); font-size: 0.82rem; }
    .summary-row { display: flex; justify-content: space-between; align-items: center; gap: 12px;
      font-size: 0.8rem; color: var(--sc-fg-1); }
    .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px;
      max-height: 320px; overflow-y: auto; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 10px;
      padding: 6px 8px; border-radius: 6px; background: var(--sc-bg-0); border: 1px solid var(--sc-border); }
    .row.disabled { opacity: 0.65; }
    .row label { display: flex; align-items: center; gap: 8px; min-width: 0; cursor: pointer; }
    /* Pledge names arrive as one long token ("Standalone_Ship_..."): they break
       anywhere rather than pushing the badge off the row. */
    .src { font-size: 0.85rem; color: var(--sc-fg-0); overflow-wrap: anywhere; }
    .nick { font-size: max(0.76rem, var(--sc-fs-floor)); color: var(--sc-fg-2); font-style: italic; overflow-wrap: anywhere; }
    .badge { font-size: max(0.62rem, var(--sc-fs-floor)); padding: 2px 8px; border-radius: 999px; white-space: nowrap;
      border: 1px solid var(--sc-border); color: var(--sc-fg-2); }
    .badge.ok { color: var(--sc-success); border-color: color-mix(in srgb, var(--sc-success) 50%, transparent); }
    .badge.fuzzy { color: #f0b35c; border-color: color-mix(in srgb, #f0b35c 50%, transparent); }
    .badge.miss { color: var(--sc-danger); border-color: color-mix(in srgb, var(--sc-danger) 50%, transparent); }
    .badge.muted { font-style: italic; }
    .actions { display: flex; align-items: center; gap: 12px; }
    .done-note { color: var(--sc-success); font-size: 0.8rem; }
  `],
})
export class HangarImportComponent {
  private readonly codex = inject(CodexService);
  private readonly hangar = inject(HangarService);
  private readonly analytics = inject(AnalyticsService);

  /**
   * Rows supplied from outside instead of a picked file — the browser
   * extension's hangar handover. Same shape as a Hangar Transfer Format entry.
   */
  readonly preloadedRows = input<readonly unknown[] | null>(null);
  /** Embedded mode: the host page owns the framing, so hide card chrome + picker. */
  readonly embedded = input(false);

  readonly closed = output<void>();
  /**
   * Number of ships written from this list, over all tries. Emitted once every
   * selected row is saved, never while one failed: the host tells the extension
   * the list is done, and it is never offered again after that.
   */
  readonly imported = output<number>();

  readonly entries = signal<ImportEntry[]>([]);
  readonly parsing = signal(false);
  readonly importing = signal(false);
  readonly parseError = signal<string | null>(null);
  readonly dragActive = signal(false);
  readonly doneCount = signal(0);

  constructor() {
    // untracked: buildEntries reads hangar.ships(), which would otherwise
    // become an effect dependency and re-run the import on every hangar write.
    effect(() => {
      const rows = this.preloadedRows();
      if (rows && rows.length > 0) untracked(() => void this.loadRows(rows));
    });
  }

  matchedCount(): number {
    return this.entries().filter((e) => e.match).length;
  }
  selectedCount(): number {
    return this.entries().filter((e) => e.selected).length;
  }
  failedCount(): number {
    return this.entries().filter((e) => e.failed).length;
  }
  matchName(e: ImportEntry): string {
    return e.match?.nameLocalized ?? e.match?.classNameSlug ?? '';
  }

  onDragOver(ev: DragEvent): void {
    if (!ev.dataTransfer?.types.includes('Files')) return;
    ev.preventDefault();
    this.dragActive.set(true);
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.dragActive.set(false);
    const file = ev.dataTransfer?.files?.[0];
    if (file) void this.parseFile(file);
  }

  onFileInput(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.parseFile(file);
  }

  toggle(index: number): void {
    this.entries.set(
      this.entries().map((e, i) => (i === index ? { ...e, selected: !e.selected } : e)),
    );
  }

  reset(): void {
    this.entries.set([]);
    this.parseError.set(null);
    this.doneCount.set(0);
  }

  private async parseFile(file: File): Promise<void> {
    this.parsing.set(true);
    this.parseError.set(null);
    this.doneCount.set(0);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const list = Array.isArray(json) ? json : null;
      if (!list) throw new Error('not-array');
      await this.buildEntries(list);
    } catch (err) {
      const code = (err as Error).message;
      this.parseError.set(
        code === 'not-array' || code === 'no-ships'
          ? 'hangar.import.errNoShips'
          : 'hangar.import.errParse',
      );
    } finally {
      this.parsing.set(false);
    }
  }

  /** Load rows handed in by the browser extension (no file involved). */
  async loadRows(list: readonly unknown[]): Promise<void> {
    this.parsing.set(true);
    this.parseError.set(null);
    this.doneCount.set(0);
    try {
      await this.buildEntries(list);
    } catch {
      this.parseError.set('hangar.import.errNoShips');
    } finally {
      this.parsing.set(false);
    }
  }

  private async buildEntries(list: readonly unknown[]): Promise<void> {
    {
      // Tolerant extraction: HTF core `name` is the ship type; `ship_code`
      // (e.g. ANVL_Carrack) matches our classNameSlug convention directly.
      const rawEntries = list
        .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
        .filter((r) => !r['entity_type'] || r['entity_type'] === 'ship')
        .slice(0, MAX_ENTRIES);
      if (rawEntries.length === 0) throw new Error('no-ships');

      const inHangar = new Set(this.hangar.ships().map((s) => s.shipClassName));
      const codes = [
        ...new Set(
          rawEntries
            .map((r) => (typeof r['ship_code'] === 'string' ? (r['ship_code'] as string) : ''))
            .filter(Boolean),
        ),
      ];
      const exact = codes.length ? await this.codex.getShipsByClassNames(codes) : new Map<string, CodexListRow>();

      const entries: ImportEntry[] = [];
      for (const r of rawEntries) {
        const sourceName = str(r['name']) || str(r['ship_name']) || str(r['ship_code']) || '?';
        const shipCode = str(r['ship_code']) || null;
        const nick = str(r['ship_name']);
        let match: CodexListRow | null = shipCode ? (exact.get(shipCode) ?? null) : null;
        let matchKind: ImportEntry['matchKind'] = match ? 'exact' : null;
        if (!match && sourceName !== '?') {
          // Fuzzy fallback: catalog name search, first hit wins — the preview
          // shows the resolved name so the user can deselect bad matches.
          try {
            const res = await this.codex.listByKind('ship', { search: sourceName, limit: 1 });
            match = res.rows[0] ?? null;
            matchKind = match ? 'fuzzy' : null;
          } catch (error) {
            logWarn('hangar', 'import match search failed', { sourceName, error });
            /* search unavailable → entry stays unmatched */
          }
        }
        const already = !!match && inHangar.has(match.classNameSlug);
        entries.push({
          sourceName,
          customName: nick && nick.toLowerCase() !== sourceName.toLowerCase() ? nick : null,
          shipCode,
          match,
          matchKind,
          alreadyInHangar: already,
          selected: !!match && !already,
          failed: false,
          savedId: null,
        });
      }
      this.entries.set(entries);
    }
  }

  /** Saves the selected rows. After a failure the same call is the retry: saved rows are no longer selected. */
  async runImport(): Promise<void> {
    if (this.importing()) return;
    this.importing.set(true);
    let done = 0;
    const next = [...this.entries()];
    const save = async (i: number, id: string, customName: string | null): Promise<void> => {
      const e = next[i];
      if (!e.savedId) done++;
      const named = !customName || (await this.hangar.updateShip(id, { customName }));
      next[i] = named
        ? { ...e, selected: false, alreadyInHangar: true, failed: false, savedId: id }
        : { ...e, failed: true, savedId: id };
    };
    for (let i = 0; i < next.length; i++) {
      const e = next[i];
      if (!e.match || e.alreadyInHangar) continue;
      if (!e.selected) {
        next[i] = { ...e, failed: false };
        continue;
      }
      const id = e.savedId ?? (await this.hangar.addShip(e.match.classNameSlug, 'owned'))?.id;
      if (id) await save(i, id, e.customName);
      else next[i] = { ...e, failed: true };
    }
    if (next.some((e) => e.failed && !e.savedId)) {
      // addShip answers null as well for a ship the hangar holds but this page has not
      // loaded, or whose answer got lost. The fresh hangar tells those from real failures.
      await this.hangar.loadAll();
      for (let i = 0; i < next.length; i++) {
        const e = next[i];
        const ship = e.failed && !e.savedId && e.match ? this.hangar.shipByClassName(e.match.classNameSlug) : null;
        if (ship) await save(i, ship.id, ship.customName ? null : e.customName);
      }
    }
    this.entries.set(next);
    this.doneCount.update((n) => n + done);
    this.importing.set(false);
    if (done > 0) {
      this.analytics.track('hangar:fleet_import', {
        ships_imported: done,
        total_in_file: next.length,
        source: this.embedded() ? 'extension' : 'file',
      });
    }
    if (!next.some((e) => e.failed)) this.imported.emit(this.doneCount());
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}
