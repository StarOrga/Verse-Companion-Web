import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { VerseApiService } from '../data/verse-api.service';

/** A reload failed while stars are on screen: they stay, this line says so and tries again. */
@Component({
  selector: 'sc-explorer-stale',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, ScActionDirective],
  template: `
    @if (shown()) {
      <p class="stale" role="status">
        <span>{{ 'starmap.stale' | translate }}</span>
        <button type="button" scAction tier="secondary" [busy]="retrying()" (click)="retry()">{{ 'errors.retry' | translate }}</button>
      </p>
    }
  `,
  styles: [
    `
      :host { display: contents; }
      .stale { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-gap-2); margin: 0 0 var(--sc-gap-2); color: var(--sc-fg-1); font-size: 0.875rem; }
    `,
  ],
})
export class ExplorerStaleComponent {
  private readonly api = inject(VerseApiService);
  /** Keeps the line (and the focus on its button) while its own retry runs. */
  readonly retrying = signal(false);
  readonly shown = computed(() => !!this.api.explorer() && (this.retrying() || this.api.explorerState() === 'error'));

  async retry(): Promise<void> {
    if (this.retrying()) return;
    this.retrying.set(true);
    try {
      await this.api.loadExplorer();
    } finally {
      this.retrying.set(false);
    }
  }
}
