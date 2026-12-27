import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScPopupComponent } from '../../shared/popup/sc-popup.component';
import { ScSelectComponent, type ScSelectOption } from '../../shared/sc-select.component';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HQ_POPUP_CONTENT_STYLES } from '../plan/hq-popup-content.styles';
import { spotIdOf } from './hq-spot-places';
import { parseAmount, reservedOf } from './hq-stock-counter';
import { type MoveBlock, type MovePlan, isMovePlan, movableFree } from './hq-stock-move';
import { HqStockMoveService } from './hq-stock-move.service';
import { groupPlaces, placeInfo, placeSub } from './hq-stock-places';

/** A stock entry by its key. */
export interface MoveEntry {
  readonly location: string;
  readonly name: string;
}

/**
 * "Move" (HQ redesign C1): the target place (every place of the stock, the catalogue and every saved spot) and, for
 * ONE entry, the amount (default = all of it). The dialog is the confirmation: nothing is written before "Move".
 * With several entries each one moves whole; entries already at the target stay. Closes only through its X,
 * Cancel or Escape; emits `true` when something moved.
 */
@Component({
  selector: 'sc-hq-move-dialog',
  standalone: true,
  imports: [FormsModule, TranslatePipe, ScActionDirective, ScPopupComponent, ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-popup kind="dialog" [eyebrow]="subtitle()" [title]="'hq.bestand.move.title' | translate" (closed)="onPopupClosed()">
      <div class="pbody">
        @if (error(); as e) { <p class="dlg-err" role="alert">{{ e | translate }}@if (partial(); as p) { {{ 'hq.bestand.move.partial' | translate: p }} }</p> }
        @if (row(); as r) {
          <p class="dlg-msg from">{{ 'hq.bestand.move.from' | translate: { qty: fmt(r.qty), place: label(r.location) } }}</p>
        }
        <div class="row">
          <!-- A div, not a label: a label would hand the click on a list option on to the trigger and open the list again. -->
          <div class="fld">
            <span>{{ 'hq.bestand.move.to' | translate }}</span>
            <sc-select class="to" [options]="placeOptions()" [value]="to()" [allowEmpty]="true" placeholderKey="hq.bestand.move.pick"
                       [ariaLabel]="'hq.bestand.move.to' | translate" (valueChange)="to.set($event)" />
          </div>
          @if (row(); as r) {
            <div class="fld amt">
              <label class="sc-float-field num">
                <input type="text" class="sc-input" name="move-amount" inputmode="decimal" autocomplete="off" placeholder=" " [ngModel]="amountText()" (ngModelChange)="amountText.set($event)"
                       [attr.aria-invalid]="amountBlock() ? 'true' : null" />
                <span class="sc-float-label">{{ 'hq.bestand.move.amount' | translate }}</span>
              </label>
              <i>{{ 'hq.bestand.move.of' | translate: { qty: fmt(r.qty) } }}</i>
            </div>
          }
        </div>
        @if (block(); as b) {
          <p class="dlg-err" role="alert">{{ 'hq.bestand.move.block.' + b | translate: { free: freeText() } }}</p>
        } @else {
          @for (n of notes(); track n.key) { <p class="hint">{{ n.key | translate: n.params }}</p> }
        }
      </div>
      <ng-container popupActions>
        <button type="button" scAction tier="primary" class="go" [busy]="busy()" [disabled]="busy() || !canMove()" (click)="move()">{{ 'hq.bestand.move.go' | translate }}</button>
        <button type="button" scAction tier="secondary" [disabled]="busy()" (click)="closed.emit(moved())">{{ 'common.dialog.cancel' | translate }}</button>
      </ng-container>
    </sc-popup>
  `,
  styles: [
    HQ_POPUP_CONTENT_STYLES,
    `
      .row { display: flex; flex-wrap: wrap; gap: var(--sc-space-3, 12px); align-items: flex-end; }
      .fld { flex: 1 1 14rem; min-width: 0; display: flex; flex-direction: column; gap: var(--sc-space-1, 4px); }
      .fld > span:first-child { color: var(--sc-fg-2); font-size: 0.82rem; }
      .amt { flex: 0 1 auto; flex-direction: row; align-items: center; gap: var(--sc-space-2, 8px); }
      .amt i { font-style: normal; color: var(--sc-fg-2); font-size: 0.82rem; white-space: nowrap; }
      .num { width: 9rem; }
      .sc-input[aria-invalid='true'] { border-color: var(--sc-warning); }
      .hint { margin: 0; color: var(--sc-fg-2); font-size: 0.82rem; }
    `,
  ],
})
export class HqMoveDialogComponent {
  readonly entries = input.required<readonly MoveEntry[]>();
  /** Every place the stock page knows (stored places and saved spots); the catalogue joins by itself. */
  readonly places = input<readonly string[]>([]);
  readonly closed = output<boolean>();

  private readonly inv = inject(HqInventoryService);
  private readonly mover = inject(HqStockMoveService);
  private readonly i18n = inject(TranslateService);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly moved = signal(false);
  protected readonly to = signal<string | null>(null);
  /** Empty = the whole entry. */
  protected readonly amountText = signal('');

  private readonly single = computed(() => (this.entries().length === 1 ? this.entries()[0] : null));
  /** The one entry as the stock holds it now. */
  protected readonly row = computed(() => {
    const e = this.single();
    return e ? (this.inv.items().find((i) => i.location === e.location && i.name === e.name) ?? null) : null;
  });
  protected readonly subtitle = computed(() => this.single()?.name ?? this.i18n.instant('hq.bestand.deck.selected', { n: this.entries().length }));

  /** Catalogue, stored places and saved spots by system; the single entry's own place is left out. */
  protected readonly placeOptions = computed<ScSelectOption[]>(() => {
    const own = this.single()?.location ?? null;
    return groupPlaces(this.places(), new Map())
      .flatMap((g) => g.bodies.flatMap((b) => b.places))
      .filter((p) => p.id !== own)
      .map((p) => {
        const sub = placeSub(p);
        const name = sub ? `${p.name} · ${sub}` : p.name;
        return { value: p.id, labelKey: 'common.select.none', label: spotIdOf(p.id) ? this.i18n.instant('hq.bestand.move.spotLabel', { name }) : name };
      });
  });

  private readonly amount = computed<number | null>(() => {
    const r = this.row();
    if (!r || !this.amountText().trim()) return null;
    return parseAmount(this.amountText(), r.unit);
  });
  protected readonly amountBlock = computed(() => !!this.row() && this.amountText().trim() !== '' && this.amount() === null);

  /** Entries that moved already: when a later one fails, the next try is about the rest. */
  private readonly done = signal<ReadonlySet<MoveEntry>>(new Set());
  private readonly open = computed(() => this.entries().filter((e) => !this.done().has(e)));
  protected readonly partial = computed(() => (this.done().size ? { n: this.done().size, total: this.entries().length } : null));

  /** The plans of the open entries for the chosen place; entries already there are left out. */
  private readonly plans = computed<(MovePlan | { block: MoveBlock })[]>(() => {
    const to = this.to();
    if (!to) return [];
    return this.open()
      .filter((e) => e.location !== to)
      .map((e) => this.mover.plan({ ...e, to, amount: this.single() ? this.amount() : null }));
  });
  protected readonly block = computed<MoveBlock | null>(() => {
    if (this.amountBlock()) return 'amount';
    const hit = this.plans().find((p) => !isMovePlan(p));
    return hit && !isMovePlan(hit) ? hit.block : null;
  });
  protected readonly canMove = computed(() => !!this.to() && !this.block() && this.plans().length > 0);
  protected readonly freeText = computed(() => {
    const r = this.row();
    return r ? this.fmt(movableFree(r)) : '';
  });

  /** What the move will do, in sentences: merge at the target, reservations, entries that stay. */
  protected readonly notes = computed<{ key: string; params: Record<string, unknown> }[]>(() => {
    const to = this.to();
    const plans = this.plans().filter(isMovePlan);
    if (!to || !plans.length) return [];
    const out: { key: string; params: Record<string, unknown> }[] = [];
    const place = this.label(to);
    const r = this.row();
    if (r) {
      const p = plans[0];
      if (p.target.existed) out.push({ key: 'hq.bestand.move.merge', params: { place, have: this.fmt(p.target.qtyBefore), sum: this.fmt(p.target.qty) } });
      if (p.whole && p.reservations.length) out.push({ key: 'hq.bestand.move.withReservations', params: { n: p.reservations.length } });
      if (!p.whole && reservedOf(r) > 0) out.push({ key: 'hq.bestand.move.partKeepsReservations', params: { free: this.freeText() } });
      if (!p.whole) out.push({ key: 'hq.bestand.move.partStays', params: { qty: this.fmt(p.source?.qty ?? 0), place: this.label(r.location) } });
    } else {
      out.push({ key: 'hq.bestand.move.multi', params: { n: plans.length, place } });
      const stay = this.open().length - plans.length;
      if (stay > 0) out.push({ key: 'hq.bestand.move.alreadyThere', params: { n: stay, place } });
      const merged = plans.filter((p) => p.target.existed).length;
      if (merged) out.push({ key: 'hq.bestand.move.multiMerge', params: { n: merged } });
    }
    return out;
  });

  /** ✕ / Escape / Back while a move runs are ignored. */
  protected onPopupClosed(): void {
    if (!this.busy()) this.closed.emit(this.moved());
  }

  protected label(location: string): string {
    return placeInfo(location).name;
  }

  protected fmt(n: number): string {
    const unit = this.row()?.unit ?? 'pcs';
    const v = n.toLocaleString(this.i18n.getCurrentLang() || undefined, { maximumFractionDigits: 3 });
    return unit === 'scu' ? `${v} SCU` : `${v}×`;
  }

  protected async move(): Promise<void> {
    const to = this.to();
    if (!to || !this.canMove() || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const amount = this.single() ? this.amount() : null;
      for (const e of this.open().filter((x) => x.location !== to)) {
        if (!(await this.mover.move({ ...e, to, amount }))) {
          this.error.set(this.mover.error() ?? 'errors.generic');
          return;
        }
        this.moved.set(true);
        this.done.update((d) => new Set(d).add(e));
      }
      this.closed.emit(true);
    } finally {
      this.busy.set(false);
    }
  }
}
