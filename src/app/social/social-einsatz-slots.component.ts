import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, output, untracked } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { SocialService } from './social.service';
import { EinsatzCrew, SLOTS_MAX, SLOT_LABEL_MAX, SlotDraft } from './social.types';

/**
 * The owner names the crew slots of one Einsatz. Every row keeps the id of its
 * slot, so renaming or removing one never moves the people on the others.
 */
@Component({
  selector: 'sc-social-einsatz-slots',
  standalone: true,
  imports: [TranslatePipe, ScActionDirective, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h4 id="einsatz-slots">{{ 'social.einsatz.slotsTitle' | translate: { max: max } }}</h4>
    <ul aria-labelledby="einsatz-slots">
      @for (row of rows(); track $index) {
        <li>
          <input type="text" class="sc-input" [value]="row.label" [attr.maxlength]="labelMax"
                 [attr.aria-label]="'social.einsatz.slotName' | translate: { n: $index + 1 }"
                 (input)="rename($index, $any($event.target).value)" />
          <button type="button" scAction tier="tertiary" tone="danger"
                  [attr.aria-label]="'social.einsatz.slotRemove' | translate"
                  [scTooltip]="'social.einsatz.slotRemove' | translate" scTooltipTier="label" (click)="remove($index)">✕</button>
        </li>
      }
    </ul>
    <div class="actions">
      <button type="button" scAction tier="secondary" class="add" [disabled]="rows().length >= max" (click)="add()">
        {{ 'social.einsatz.slotAdd' | translate }}
      </button>
      <button type="button" scAction tier="secondary" class="save" [busy]="social.busy()" (click)="save()">
        {{ 'social.einsatz.slotsSave' | translate }}
      </button>
    </div>
  `,
  styles: [`
    :host { display: block; margin-top: 16px; }
    h4 { margin: 0; font-size: 0.9rem; color: var(--sc-fg-2); font-weight: 400; }
    ul { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    li { display: flex; align-items: center; gap: 8px; }
    .sc-input { flex: 1 1 auto; min-width: 0; max-width: 420px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  `],
})
export class SocialEinsatzSlotsComponent {
  protected readonly social = inject(SocialService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly einsatzId = input.required<string>();
  readonly crew = input.required<EinsatzCrew>();
  readonly saved = output<{ einsatzId: string; crew: EinsatzCrew }>();

  protected readonly max = SLOTS_MAX;
  protected readonly labelMax = SLOT_LABEL_MAX;

  private readonly stored = computed(() => this.crew().slots.map((s): SlotDraft => ({ id: s.id, label: s.label })));
  /** Starts over only when the stored slots change: a new answer in the crew keeps what is being typed. */
  readonly rows = linkedSignal<string, SlotDraft[]>({
    source: () => this.einsatzId() + JSON.stringify(this.stored()),
    computation: () => untracked(this.stored),
  });

  rename(i: number, label: string): void {
    this.rows.update((rows) => rows.map((r, j) => (j === i ? { ...r, label } : r)));
  }

  add(): void {
    if (this.rows().length >= SLOTS_MAX) return;
    this.rows.update((rows) => [...rows, { id: null, label: '' }]);
    this.focusRow(this.rows().length - 1);
  }

  remove(i: number): void {
    this.rows.update((rows) => rows.filter((_, j) => j !== i));
    this.focusRow(Math.min(i, this.rows().length - 1));
  }

  async save(): Promise<void> {
    const einsatzId = this.einsatzId();
    const slots = this.rows().map((r) => ({ ...r, label: r.label.trim() })).filter((r) => r.label.length > 0);
    const crew = await this.social.saveSlots(einsatzId, slots);
    if (crew) this.saved.emit({ einsatzId, crew });
  }

  /** The keyboard stays in the list: on the new row, or on the one that moved up. */
  private focusRow(i: number): void {
    afterNextRender(() => {
      const el = this.host.nativeElement;
      (el.querySelectorAll<HTMLElement>('input')[i] ?? el.querySelector<HTMLElement>('.add'))?.focus();
    }, { injector: this.injector });
  }
}
