import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { CodexService, toLang } from '../../codex/codex.service';
import { hitTitle } from '../../codex/search/codex-search-model';
import { toErrorKey } from '../../core/describe-error';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScPopupComponent } from '../../shared/popup/sc-popup.component';
import { HQ_POPUP_CONTENT_STYLES } from '../plan/hq-popup-content.styles';
import { HqCraftableService } from './hq-craftable';
import { HqCraftableSwitchComponent } from './hq-craftable-switch.component';

/** A blueprint the reader picked from the Codex: its class name (the Sammlung key) and its shown name. */
export interface PickedBlueprint {
  readonly className: string;
  readonly name: string;
}

/**
 * "Blaupause anlegen": a blueprint is chosen from the Codex catalogue, never typed freely, so the Sammlung entry
 * carries the real class name (its tile links to the blueprint page, the Material path finds it). Blueprints the
 * reader already has are shown but not offered again. The switch "Nur aus meinem Lager baubar" (round 9 `r9-d-craft`)
 * swaps the name search for every blueprint whose material the own stock covers ({@link HqCraftableService}).
 */
@Component({
  selector: 'sc-hq-blueprint-picker',
  standalone: true,
  imports: [TranslatePipe, ScActionDirective, ScPopupComponent, HqCraftableSwitchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-popup kind="large" [eyebrow]="'hq.title' | translate" [title]="'hq.bestand.addBlueprint' | translate" (closed)="closed.emit()">
        <div class="pbody">
          <p class="hint">{{ 'hq.bestand.bpPick.hint' | translate }}</p>
          <sc-hq-craftable-switch surface="stock" />
          <label class="sc-float-field">
            <input #q class="sc-input" type="search" name="bp-q" autocomplete="off" maxlength="80" [value]="term()"
                   placeholder=" " (input)="onInput($any($event.target).value)"
                   aria-describedby="bp-pick-msg" />
            <span class="sc-float-label">{{ 'hq.bestand.bpPick.label' | translate }}</span>
          </label>
          <p id="bp-pick-msg" class="msg" role="status">
            @if (craft.onlyCraftable()) {
              @switch (craft.state()) {
                @case ('error') {
                  <span class="err">{{ (craft.error() ?? 'errors.generic') | translate }}</span>
                  <button type="button" scAction tier="secondary" class="retry" (click)="craft.loadFromStock()">{{ 'errors.retry' | translate }}</button>
                }
                @case ('ready') {
                  @if (craft.stockEmpty()) {
                    {{ 'hq.bestand.craftable.emptyStock' | translate }}
                  } @else if (!craft.craftable().length) {
                    {{ 'hq.bestand.craftable.none' | translate }}
                  } @else if (!shown().length) {
                    {{ 'hq.bestand.bpPick.none' | translate }}
                  }
                }
                @default {
                  {{ 'hq.bestand.craftable.loading' | translate }}
                }
              }
            } @else if (error(); as k) {
              <span class="err">{{ k | translate }}</span>
            } @else if (searching()) {
              {{ 'hq.bestand.bpPick.searching' | translate }}
            } @else if (answered() && !hits().length) {
              {{ 'hq.bestand.bpPick.none' | translate }}
            }
          </p>
          @if (shown().length) {
            <ul class="list" [attr.aria-label]="(craft.onlyCraftable() ? 'hq.bestand.craftable.results' : 'hq.bestand.bpPick.results') | translate">
              @for (h of shown(); track h.className) {
                <li>
                  <span class="nm">{{ h.name }}</span>
                  @if (isOwned(h.className)) {
                    <span class="have">{{ 'hq.bestand.bpPick.owned' | translate }}</span>
                  } @else {
                    <button type="button" scAction tier="secondary" [attr.aria-label]="'hq.bestand.bpPick.addAria' | translate: { name: h.name }"
                            (click)="picked.emit(h)">{{ 'hq.bestand.bpPick.add' | translate }}</button>
                  }
                </li>
              }
            </ul>
          }
        </div>
    </sc-popup>
  `,
  styles: [
    HQ_POPUP_CONTENT_STYLES,
    `.hint { margin: 0; color: var(--sc-fg-2); font-size: max(0.82rem, var(--sc-fs-floor, 0.75rem)); }
     .msg { margin: 0; min-height: 1.2em; color: var(--sc-fg-2); font-size: max(0.82rem, var(--sc-fs-floor, 0.75rem)); }
     .err { color: var(--sc-warning); }
     .retry { margin-inline-start: var(--sc-space-2, 8px); }
     .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); }
     .list li { display: flex; align-items: center; gap: var(--sc-space-3, 12px); padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-0); }
     .nm { flex: 1; min-width: 0; overflow-wrap: anywhere; }
     .have { color: var(--sc-fg-2); font-size: max(0.82rem, var(--sc-fs-floor, 0.75rem)); }`,
  ],
})
export class HqBlueprintPickerComponent {
  private readonly codex = inject(CodexService);
  private readonly translate = inject(TranslateService);
  protected readonly craft = inject(HqCraftableService);

  /** Class names (lower-cased) of the blueprints the reader already has. */
  readonly owned = input<ReadonlySet<string>>(new Set());
  readonly picked = output<PickedBlueprint>();
  readonly closed = output<void>();

  protected readonly term = signal('');
  /** The name search's answer (switch off). */
  readonly hits = signal<readonly PickedBlueprint[]>([]);
  /**
   * What the list shows: switch off = the name search's hits; switch on = every blueprint the stock covers, narrowed
   * by the typed name when there is one (filtered here, no Codex search).
   */
  readonly shown = computed<readonly PickedBlueprint[]>(() => {
    if (!this.craft.onlyCraftable()) return this.hits();
    if (this.craft.state() !== 'ready') return [];
    const t = this.term().trim().toLowerCase();
    const all = this.craft.craftable();
    return t.length < 2 ? all : all.filter((b) => b.name.toLowerCase().includes(t) || b.className.toLowerCase().includes(t));
  });
  protected readonly searching = signal(false);
  protected readonly answered = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly input = viewChild<ElementRef<HTMLInputElement>>('q');
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;

  constructor() {
    afterNextRender(() => this.input()?.nativeElement.focus());
    // Switch on: match the stock against the blueprints (on every turn-on and opening: the stock may have changed).
    effect(() => {
      if (!this.craft.onlyCraftable()) return;
      untracked(() => {
        void this.craft.loadFromStock();
        // A name search typed with the switch off runs once the switch goes off again.
        if (this.term().trim().length >= 2) this.answered.set(false);
      });
    });
    effect(() => {
      if (this.craft.onlyCraftable()) return;
      untracked(() => {
        if (this.term().trim().length >= 2 && !this.answered() && !this.searching()) this.onInput(this.term());
      });
    });
  }

  protected isOwned(className: string): boolean {
    return this.owned().has(className.toLowerCase());
  }

  onInput(v: string): void {
    this.term.set(v);
    this.error.set(null);
    this.answered.set(false);
    if (this.timer) clearTimeout(this.timer);
    const seq = ++this.seq;
    const t = v.trim();
    if (t.length < 2 || this.craft.onlyCraftable()) {
      if (t.length < 2) this.hits.set([]);
      this.searching.set(false);
      return;
    }
    this.searching.set(true);
    this.timer = setTimeout(() => void this.search(t, seq), 220);
  }

  private async search(t: string, seq: number): Promise<void> {
    try {
      const res = await this.codex.searchAll(t, 12);
      if (seq !== this.seq) return;
      const lang = toLang(this.translate.getCurrentLang() ?? this.translate.getFallbackLang());
      const seen = new Set<string>();
      const out: PickedBlueprint[] = [];
      for (const h of res.hits) {
        if (h.kind !== 'blueprint' || !h.classNameSlug || seen.has(h.classNameSlug.toLowerCase())) continue;
        seen.add(h.classNameSlug.toLowerCase());
        out.push({ className: h.classNameSlug, name: hitTitle(h, lang) });
      }
      this.hits.set(out);
      this.answered.set(true);
    } catch (err) {
      if (seq !== this.seq) return;
      this.hits.set([]);
      this.error.set(toErrorKey('hq', 'stock.search', err));
    } finally {
      if (seq === this.seq) this.searching.set(false);
    }
  }
}
