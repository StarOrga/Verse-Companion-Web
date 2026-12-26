import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ProfileService } from '../auth/profile.service';
import { accountScope } from '../core/account-scope';
import { AnalyticsService } from '../core/analytics.service';
import { toErrorKey } from '../core/describe-error';
import { ScActionDirective } from '../shared/action/sc-action.directive';

/** What RSI allows in a handle. The column itself has no check, so this is the only one. */
const RSI_HANDLE = /^[A-Za-z0-9_-]{3,60}$/;

/**
 * The reader's game account name (`profiles.rsi_handle`), next to the username and built like it. Optional: an empty
 * field clears it. Personal data, so it never goes into an event or a log line.
 */
@Component({
  selector: 'sc-rsi-handle',
  standalone: true,
  imports: [TranslatePipe, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3>{{ 'settings.rsiHandle.title' | translate }}</h3>
    <p class="hint">{{ 'settings.rsiHandle.hint' | translate }}</p>
    @if (profile.loadFailed()) {
      <div class="flash error" role="alert">{{ 'settings.rsiHandle.errLoad' | translate }}</div>
      <button type="button" scAction tier="secondary" class="retry" (click)="profile.refresh()">
        {{ 'errors.retry' | translate }}
      </button>
    } @else {
      <form class="field-row" (submit)="save($event)">
        <input
          type="text"
          class="text-input"
          [value]="value()"
          (input)="onInput($event)"
          [placeholder]="'settings.rsiHandle.placeholder' | translate"
          [attr.aria-label]="'settings.rsiHandle.title' | translate"
          [disabled]="saving() || !profile.loaded()"
          maxlength="60"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false" />
        <button type="submit" scAction tier="secondary" [busy]="saving()" [disabled]="saving() || !dirty()">
          {{ (saving() ? 'settings.username.saving' : 'settings.username.save') | translate }}
        </button>
      </form>
      @if (doneKey(); as key) {
        <div class="flash success" role="status">{{ key | translate }}</div>
      }
      @if (errorKey(); as key) {
        <div class="flash error" role="alert">{{ key | translate }}</div>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    h3 { margin: 0 0 6px; font-size: 1rem; font-family: var(--sc-font-display); letter-spacing: 0.04em; }
    .hint { color: var(--sc-fg-2); margin: 0 0 12px; font-size: 0.85rem; }
    .field-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .text-input {
      flex: 1; min-width: 200px; padding: 8px 12px;
      background: var(--sc-bg-1); color: var(--sc-fg-0);
      border: 1px solid var(--sc-border); border-radius: 4px;
      font: inherit; font-size: max(0.9rem, var(--sc-fs-input));
    }
    .text-input:focus { outline: none; border-color: var(--sc-accent); }
    .flash { margin-top: 12px; padding: 9px 14px; border-radius: 4px; font-size: 0.85rem; }
    .flash.success { background: rgba(74, 222, 128, 0.1); border: 1px solid var(--sc-success); color: var(--sc-success); }
    .flash.error { background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-danger); }
    .retry { margin-top: 12px; }
    @media (max-width: 560px) {
      .text-input { min-width: 0; flex: 1 1 100%; }
      .field-row .sc-action { flex: 1 1 100%; justify-content: center; }
    }
  `],
})
export class RsiHandleComponent {
  readonly profile = inject(ProfileService);
  private readonly analytics = inject(AnalyticsService);

  readonly value = signal('');
  readonly saving = signal(false);
  /** i18n keys of the last save's result. */
  readonly doneKey = signal<string | null>(null);
  readonly errorKey = signal<string | null>(null);
  readonly dirty = computed(() => this.profile.loaded() && this.value().trim() !== (this.profile.rsiHandle() ?? ''));
  private readonly touched = signal(false);
  /** Text typed for one account must never be saved to the next one in this tab. */
  private readonly account = accountScope(() => {
    this.touched.set(false);
    this.saving.set(false);
    this.doneKey.set(null);
    this.errorKey.set(null);
  });

  constructor() {
    effect(() => {
      const saved = this.profile.rsiHandle() ?? '';
      if (!this.touched()) this.value.set(saved);
    });
  }

  onInput(e: Event): void {
    this.touched.set(true);
    this.value.set((e.target as HTMLInputElement).value);
    this.doneKey.set(null);
    this.errorKey.set(null);
  }

  async save(e: Event): Promise<void> {
    e.preventDefault();
    if (this.saving() || !this.dirty()) return;
    const next = this.value().trim();
    this.doneKey.set(null);
    this.errorKey.set(null);
    if (next && !RSI_HANDLE.test(next)) {
      this.errorKey.set('settings.rsiHandle.errInvalid');
      return;
    }
    const mine = this.account.capture();
    this.saving.set(true);
    try {
      const { error } = await this.profile.setRsiHandle(next || null);
      if (!mine()) return;
      if (error) {
        this.errorKey.set(toErrorKey('settings', 'save RSI handle', error));
        return;
      }
      this.touched.set(false); // the field follows the saved handle again
      this.doneKey.set(next ? 'settings.rsiHandle.saved' : 'settings.rsiHandle.removed');
      this.analytics.track('settings:rsi_handle_update');
    } catch (err) {
      if (mine()) this.errorKey.set(toErrorKey('settings', 'save RSI handle', err));
    } finally {
      if (mine()) this.saving.set(false);
    }
  }
}
