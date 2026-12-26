import { toErrorKey } from '../core/describe-error';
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
import { CodexListRow, CodexService, manufacturerLabel } from '../codex/codex.service';
import { withoutMaker } from '../codex/codex-poly-search';
import { normalizeSearch, rankBySearch, recordScore } from '../codex/codex-search';
import { AnalyticsService } from '../core/analytics.service';
import { HangarService } from './hangar.service';
import { HangarShip } from './hangar.types';
import { WishlistStore } from '../hq/data/wishlist.store';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ScActionDirective } from '../shared/action/sc-action.directive';

/**
 * Hangar import from a user-provided export file (#136, option 3).
 *
 * Reads a Hangar Transfer Format JSON export (docs.starcitizen.fans — the
 * format HangarXPLOR and friends emit: the user runs the export themselves
 * in their browser). We NEVER touch RSI credentials or scrape the RSI
 * account — the file is the only input. Entries are matched to the codex
 * catalog (exact ship_code first, then the name search), previewed with their
 * match state, and only user-confirmed rows are added. Only a row whose code or
 * name matches exactly comes preselected; a best guess waits for the user's tick.
 *
 * The same matching + confirm UI is reused for the browser-extension handover
 * (`preloadedRows`, see browser-extension/README.md): the extension emits rows
 * in the same shape, so there is exactly one import code path.
 */
interface ImportEntry {
  /** display name from the file (core `name` = ship type) */
  sourceName: string;
  /** user's nickname from a file's `ship_name` when it differs from the type name */
  customName: string | null;
  /** raw ship_code from the file, if any */
  shipCode: string | null;
  match: CodexListRow | null;
  matchKind: 'exact' | 'fuzzy' | null;
  /** Copies: several pledges of one hull are one row, as `hangar_ships` holds one row per ship with a count. */
  qty: number;
  /** Copies the hangar already holds, 0 when the ship is not owned. Fewer than `qty`: the import raises the count. */
  have: number;
  alreadyInHangar: boolean;
  selected: boolean;
  /** the last import run could not save this row; it stays selected for a retry */
  failed: boolean;
  /** hangar id once the ship is saved but its nickname is not: a retry only writes the name */
  savedId: string | null;
}

/**
 * Where rows come from. In a file `ship_name` is the owner's nickname; the browser extension puts the pledge's
 * label there ("Standalone Ship - Gladius"), which is nobody's nickname.
 */
type RowSource = 'file' | 'extension';

/** Name search hits read per row: the server answers alphabetically, the best one is picked here. */
const SEARCH_CANDIDATES = 50;

/** {@link recordScore} of a name that IS the term, case, diacritics and separators aside. */
const EXACT_NAME = 4;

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
      @if (loadError(); as err) {
        <div class="err" role="alert">{{ err | translate }}</div>
        <div class="actions">
          <button type="button" scAction tier="secondary" [busy]="parsing()" (click)="retryRows()">
            {{ 'errors.retry' | translate }}
          </button>
        </div>
      }

      @if (entries().length > 0) {
        <div class="summary-row">
          <span>{{ 'hangar.import.matched' | translate: { matched: matchedCount(), total: totalCount() } }}</span>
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
                <span class="src">{{ e.sourceName }}@if (e.qty > 1) { ×{{ e.qty }}}</span>
                @if (e.customName) { <span class="nick">„{{ e.customName }}"</span> }
              </label>
              <span class="state">
                @if (e.failed) {
                  <span class="badge miss">{{ 'hangar.import.failed' | translate }}</span>
                } @else if (e.alreadyInHangar) {
                  <span class="badge muted">{{ 'hangar.add.already' | translate }}</span>
                } @else if (e.have > 0) {
                  <span class="badge ok">{{ 'hangar.import.raise' | translate: { have: e.have, qty: e.qty } }}</span>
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
          @if (embedded() && failedCount() > 0 && doneCount() > 0) {
            <button type="button" scAction tier="secondary" [disabled]="importing()" (click)="finishedPartly.emit(doneCount())">
              {{ 'hangar.import.finishWithout' | translate }}
            </button>
          }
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
  private readonly wishes = inject(WishlistStore);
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
  /** The reader gives up on the rows that keep failing; carries the number of ships that were saved. */
  readonly finishedPartly = output<number>();

  readonly entries = signal<ImportEntry[]>([]);
  readonly parsing = signal(false);
  readonly importing = signal(false);
  readonly parseError = signal<string | null>(null);
  /** i18n key: the hangar or the catalog could not be read, so the rows cannot be judged yet. */
  readonly loadError = signal<string | null>(null);
  readonly dragActive = signal(false);
  readonly doneCount = signal(0);
  /** The rows behind {@link loadError}, kept for its retry. */
  private pendingRows: { list: readonly unknown[]; source: RowSource } | null = null;

  constructor() {
    // untracked: buildEntries reads hangar.ships(), which would otherwise
    // become an effect dependency and re-run the import on every hangar write.
    effect(() => {
      const rows = this.preloadedRows();
      if (rows && rows.length > 0) untracked(() => void this.loadRows(rows));
    });
  }

  matchedCount(): number {
    return countShips(this.entries().filter((e) => e.match));
  }
  totalCount(): number {
    return countShips(this.entries());
  }
  selectedCount(): number {
    return countNew(this.entries().filter((e) => e.selected));
  }
  failedCount(): number {
    return countNew(this.entries().filter((e) => e.failed));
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
    this.clearResult();
  }

  private clearResult(): void {
    this.parseError.set(null);
    this.loadError.set(null);
    this.pendingRows = null;
    this.doneCount.set(0);
  }

  private async parseFile(file: File): Promise<void> {
    this.parsing.set(true);
    this.clearResult();
    try {
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        this.parseError.set('hangar.import.errParse');
        return;
      }
      await this.buildEntries(Array.isArray(json) ? json : [], 'file');
    } finally {
      this.parsing.set(false);
    }
  }

  /** Load rows handed in by the browser extension (no file involved). */
  loadRows(list: readonly unknown[]): Promise<void> {
    return this.readRows(list, 'extension');
  }

  private async readRows(list: readonly unknown[], source: RowSource): Promise<void> {
    this.parsing.set(true);
    this.clearResult();
    try {
      await this.buildEntries(list, source);
    } finally {
      this.parsing.set(false);
    }
  }

  /** Retry of {@link loadError} with the same rows. */
  async retryRows(): Promise<void> {
    if (this.pendingRows && !this.parsing()) await this.readRows(this.pendingRows.list, this.pendingRows.source);
  }

  private async buildEntries(list: readonly unknown[], source: RowSource): Promise<void> {
    // Tolerant extraction: HTF core `name` is the ship type; `ship_code`
    // (e.g. ANVL_Carrack) matches our classNameSlug convention directly.
    const rawEntries = list
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
      .filter((r) => !r['entity_type'] || r['entity_type'] === 'ship');
    if (rawEntries.length === 0) {
      this.parseError.set('hangar.import.errNoShips');
      return;
    }
    // Without the hangar as it is now every owned ship would look new. A failed
    // read is an error state, never an empty hangar; loadAll parks it in `error`.
    await this.hangar.loadAll();
    const failed = this.hangar.error();
    if (failed) {
      this.failLoad(failed, list, source);
      return;
    }
    try {
      this.entries.set(await this.matchRows(rawEntries, source));
    } catch (err) {
      this.failLoad(toErrorKey('hangar', 'importMatch', err), list, source);
    }
  }

  private failLoad(key: string, list: readonly unknown[], source: RowSource): void {
    this.pendingRows = { list, source };
    this.loadError.set(key);
  }

  private async matchRows(
    rawEntries: readonly Record<string, unknown>[],
    source: RowSource,
  ): Promise<ImportEntry[]> {
    // A wished ship is not there yet: importing it turns the wish into an owned ship.
    const owned = new Map(
      this.hangar.ships().filter((s) => s.status === 'owned').map((s) => [s.shipClassName, s.qty ?? 1]),
    );
    const codes = [...new Set(rawEntries.map((r) => str(r['ship_code'])).filter(Boolean))];
    const exact = codes.length ? await this.codex.getShipsByClassNames(codes) : new Map<string, CodexListRow>();

    // Every row counts, however long the list: a silent cap lost ships while the import still reported success. The work
    // stays bounded by the distinct names, each searched once.
    const guesses = new Map<string, Pick<ImportEntry, 'match' | 'matchKind'>>();
    const entries: ImportEntry[] = [];
    for (const r of rawEntries) {
      const sourceName = str(r['name']) || str(r['ship_name']) || str(r['ship_code']) || '?';
      const shipCode = str(r['ship_code']) || null;
      const nick = source === 'file' ? str(r['ship_name']) : '';
      const customName = nick && nick.toLowerCase() !== sourceName.toLowerCase() ? nick : null;
      let match: CodexListRow | null = shipCode ? (exact.get(shipCode) ?? null) : null;
      let matchKind: ImportEntry['matchKind'] = match ? 'exact' : null;
      if (!match && sourceName !== '?') {
        let guess = guesses.get(sourceName);
        if (!guess) guesses.set(sourceName, (guess = await this.searchByName(sourceName)));
        ({ match, matchKind } = guess);
      }
      const slug = match?.classNameSlug;
      // One more pledge of the same hull. Guesses only join under the same source name: each stays a decision.
      const same = slug
        ? entries.find(
            (e) =>
              e.match?.classNameSlug === slug &&
              e.matchKind === matchKind &&
              (matchKind === 'exact' || e.sourceName === sourceName),
          )
        : undefined;
      if (same) {
        same.qty++;
        same.customName ??= customName;
        continue;
      }
      entries.push({
        sourceName,
        customName,
        shipCode,
        match,
        matchKind,
        qty: 1,
        have: (slug && owned.get(slug)) || 0,
        alreadyInHangar: false,
        selected: false,
        failed: false,
        savedId: null,
      });
    }
    return entries.map((e) => {
      const alreadyInHangar = e.have >= e.qty;
      return { ...e, alreadyInHangar, selected: e.matchKind === 'exact' && !alreadyInHangar };
    });
  }

  /**
   * The catalog ship a name stands for. The server orders alphabetically, so the hits are ranked here ("Gladius" leads
   * with the Gladius, not with the "Gladius Blade"). A failed search throws: it is not "no match".
   */
  private async searchByName(name: string): Promise<Pick<ImportEntry, 'match' | 'matchKind'>> {
    const res = await this.codex.listByKind('ship', { search: name, limit: SEARCH_CANDIDATES });
    const ids = (r: CodexListRow) => [r.classNameSlug];
    const best = rankBySearch(name, res.rows, shipNames, ids)[0];
    if (!best) return { match: null, matchKind: null };
    return { match: best, matchKind: recordScore(name, shipNames(best), ids(best)) === EXACT_NAME ? 'exact' : 'fuzzy' };
  }

  /** Saves the selected rows. After a failure the same call is the retry: saved rows are no longer selected. */
  async runImport(): Promise<void> {
    if (this.importing()) return;
    this.importing.set(true);
    let done = 0;
    const next = foldHulls(this.entries());
    const save = async (i: number, id: string, customName: string | null): Promise<void> => {
      const e = next[i];
      if (!e.savedId) done += e.qty - e.have;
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
      if (e.savedId) {
        await save(i, e.savedId, e.customName);
        continue;
      }
      const ship = await this.writeShip(e.match.classNameSlug, e.qty);
      if (ship) await save(i, ship.id, ship.customName ? null : e.customName);
      else next[i] = { ...e, failed: true };
    }
    if (next.some((e) => e.failed && !e.savedId)) {
      // addShip answers null as well for a ship the hangar holds but this page has not
      // loaded, or whose answer got lost. The fresh hangar tells those from real failures.
      await this.hangar.loadAll();
      for (let i = 0; i < next.length; i++) {
        const e = next[i];
        const ship = e.failed && !e.savedId && e.match ? this.hangar.shipByClassName(e.match.classNameSlug) : null;
        // Still a wish, or still too few copies: that is what failed.
        if (ship && ship.status !== 'wishlist' && (ship.qty ?? 1) >= e.qty) await save(i, ship.id, ship.customName ? null : e.customName);
      }
    }
    // An unticked guess for a hull that is saved now has nothing left to add.
    const saved = new Set(next.filter((e) => e.savedId).map((e) => e.match?.classNameSlug));
    for (let i = 0; i < next.length; i++) {
      if (!next[i].selected && saved.has(next[i].match?.classNameSlug)) next[i] = { ...next[i], alreadyInHangar: true };
    }
    this.entries.set(next);
    this.doneCount.update((n) => n + done);
    this.importing.set(false);
    if (done > 0) {
      this.analytics.track('hangar:fleet_import', {
        ships_imported: done,
        total_in_file: this.totalCount(),
        source: this.embedded() ? 'extension' : 'file',
      });
    }
    if (!next.some((e) => e.failed)) this.imported.emit(this.doneCount());
  }

  /** The owned ship, or null when it could not be saved. */
  private async writeShip(slug: string, qty: number): Promise<HangarShip | null> {
    const ship =
      this.hangar.ships().find((s) => s.shipClassName === slug) ??
      (await (qty > 1 ? this.hangar.addShip(slug, 'owned', { qty }) : this.hangar.addShip(slug, 'owned')));
    if (ship?.status === 'wishlist') return (await this.fulfilWish(ship, qty)) ? ship : null;
    // The list knows of more copies than the hangar: raise the count, never lower it.
    if (ship && (ship.qty ?? 1) < qty) return (await this.hangar.updateShip(ship.id, { qty })) ? ship : null;
    return ship;
  }

  /**
   * The wished row becomes the owned one. `hangar_ships` holds one row per ship, so copies wished beyond the bought
   * ones move to the wishlist table (as NachschubEdgeService does), and they move FIRST: when a write fails half-way
   * the wish may count too much for a moment, but never gets lost.
   */
  private async fulfilWish(ship: HangarShip, qty: number): Promise<boolean> {
    const left = (ship.qty ?? 1) - qty;
    const wish = { kind: 'ship', className: ship.shipClassName, name: ship.customName };
    let before = 0;
    if (left > 0) {
      await this.wishes.ensureLoaded();
      if (!this.wishes.loaded()) return false;
      before = this.wishes.qtyOf('ship', ship.shipClassName);
      if (!(await this.wishes.setQty(wish, before + left))) return false;
    }
    if (await this.hangar.updateShip(ship.id, { status: 'owned', qty })) return true;
    if (left > 0) await this.wishes.setQty(wish, before);
    return false;
  }
}

/** One row per hull to write: a ticked guess may name the ship another ticked row already holds. */
function foldHulls(rows: readonly ImportEntry[]): ImportEntry[] {
  const out: ImportEntry[] = [];
  const open = (e: ImportEntry) => e.selected && !!e.match && !e.savedId;
  for (const e of rows) {
    const i = open(e) ? out.findIndex((o) => open(o) && o.match?.classNameSlug === e.match?.classNameSlug) : -1;
    if (i < 0) out.push(e);
    else out[i] = { ...out[i], qty: out[i].qty + e.qty, customName: out[i].customName ?? e.customName };
  }
  return out;
}

/** Ships an import of these rows adds: the copies the hangar does not hold yet. */
function countNew(rows: readonly ImportEntry[]): number {
  return rows.reduce((n, e) => n + e.qty - e.have, 0);
}

/** Ships behind a set of rows: every copy counts. */
function countShips(rows: readonly ImportEntry[]): number {
  return rows.reduce((n, e) => n + e.qty, 0);
}

/** The catalog says "Anvil Carrack" or "RSI Aurora MR", a hangar "Carrack" or "Aurora MR": both are the ship's name. */
function shipNames(r: CodexListRow): (string | null)[] {
  const maker = manufacturerLabel(r, 'en');
  return [r.nameLocalized, withoutMaker(r.nameLocalized, maker) ?? withoutMakerShortForm(r, maker)];
}

/** The name behind the maker's code or initials ("MISC", "RSI", "C.O."), or null when it does not start with them. */
function withoutMakerShortForm(r: CodexListRow, maker: string | null): string | null {
  const [first, ...rest] = (r.nameLocalized ?? '').trim().split(/\s+/);
  if (rest.length === 0) return null;
  const short = [r.manufacturerCode, (maker ?? '').split(/\s+/).map((w) => w.charAt(0)).join('')]
    .map((s) => normalizeSearch(s ?? ''))
    .filter(Boolean);
  return short.includes(normalizeSearch(first).replace(/\./g, '')) ? rest.join(' ') : null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}
