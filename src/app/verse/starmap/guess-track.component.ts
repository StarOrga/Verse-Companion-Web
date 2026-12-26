import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { VerseApiService } from '../data/verse-api.service';
import type { VerseGuess, VerseGuessOption } from '../data/verse.models';
import { railCurve } from './starmap.model';
import { TRACK_STYLES } from './track-styles';

const RIM_K = 1.05;

/** Short token label: the name without its manufacturer ("RSI Zeus Mk II" → "Zeus Mk II"). */
export function shortShipName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(' ') : name;
}

/**
 * Sternbild erkennen: the 7 hull options as calm holographic tokens on the
 * scanner rail. One click is the one try (the ⓘ says so) — no popup, no second
 * click. The pick is held in an undo window first (see UndoToastService): only
 * when it closes is the guess sent, so undo reverts it without a backend write
 * and without revealing the answer. A wrong guess calmly reveals the answer.
 */
@Component({
  selector: 'sc-guess-track',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, ScTooltipDirective, ScActionDirective],
  template: `
    @let g = guess();
    <div class="head">
      <span class="kind">
        <svg class="scope" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M3.2 13.6L16.4 7.4l1.7 3.5L4.9 17.1z" /><path d="M16.4 7.4l3-1.4 1.7 3.5-3 1.4" />
          <path d="M11.5 14.1L8 21.5M11.5 14.1L15 21.5M11.5 14.1v7.4" /><path class="g" d="M21.6 1.4v3.4M19.9 3.1h3.4" />
        </svg>
        {{ 'starmap.guess.kind' | translate }}
      </span>
      <b [scTooltip]="'starmap.guess.state.' + state() | translate" scTooltipTier="label">{{ headKey() | translate: { name: answerName() } }}</b>
      <button type="button" class="info" [attr.aria-label]="'starmap.guess.ruleAria' | translate"
              [scTooltip]="'starmap.guess.rule' | translate" scTooltipTier="help">i</button>
    </div>
    @if (loadError()) {
      <p class="err" role="alert">
        {{ loadError()! | translate }}
        <button type="button" class="retry" (click)="load()">{{ 'errors.retry' | translate }}</button>
      </p>
    } @else if (unavailable()) {
      <!-- No answer for this patch (or the server said so on load): say why instead of seven silent ghost tokens. -->
      <p class="none" role="status">{{ 'starmap.guess.foot.unavailable' | translate }}</p>
    } @else {
      <div class="rail" [style.--k]="rimK + 'px'" [style.--rim]="curve.height + 'px'" [attr.aria-busy]="options().length === 0">
        @let mine = g.guessedClass ?? pending();
        @for (o of options(); track o.className; let i = $index) {
          @let isMine = o.className === mine;
          <!-- #490: the own pick is unmistakable at rest — the comet track's own-tip look
               (amber frame and fill) plus a pointer above it; it never dims with the rest. -->
          <button type="button" class="tok ship" [style.--i]="options().length - 1 - i"
                  [class.answer]="g.state !== 'open' && o.className === g.answerClass"
                  [class.mine]="isMine"
                  [class.dim]="g.state !== 'open' && o.className !== g.answerClass && !isMine"
                  [disabled]="g.state !== 'open' || busy() || answered() || pending() !== null"
                  [attr.aria-label]="(isMine ? 'starmap.guess.mineAria' : 'starmap.guess.optionAria') | translate: { name: o.name }"
                  [scTooltip]="isMine ? ('starmap.guess.mineAria' | translate: { name: o.name }) : o.name" scTooltipTier="label"
                  (click)="pick(o)">
            <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M16 3L18.5 12L28 20L28 23L19 21L18 27L14 27L13 21L4 23L4 20L13.5 12Z" /></svg>
            <small>{{ short(o.name) }}</small>
          </button>
        } @empty {
          @for (i of placeholders; track i) { <span class="tok ship ghost" [style.--i]="6 - i" aria-hidden="true"></span> }
        }
        <svg class="curve" [attr.viewBox]="'0 0 100 ' + curve.height" preserveAspectRatio="none" [style.height.px]="curve.height" aria-hidden="true" focusable="false">
          <path [attr.d]="curve.d" vector-effect="non-scaling-stroke" />
        </svg>
      </div>
    }
    @if (footKey() || error() || nextName()) {
      <div class="foot">
        @if (footKey(); as fk) { <span>{{ fk | translate: { name: answerName() } }}</span> }
        @if (error()) { <span class="err" role="alert">{{ error()! | translate }}</span> }
        @if (nextName(); as nn) {
          <!-- This map's guess is done or not possible: lead to the map whose ship can still be guessed (#455). -->
          <span class="next">
            <button type="button" scAction tier="secondary" (click)="openLine.emit(nextLine()!)">
              {{ 'starmap.guess.openNext' | translate: { patch: nn } }}
            </button>
          </span>
        }
      </div>
    }
  `,
  styles: [
    TRACK_STYLES,
    `
      .scope { width: 20px; height: 20px; fill: none; stroke: var(--sc-accent); stroke-width: 1.3; stroke-linejoin: round; stroke-linecap: round;
        filter: drop-shadow(0 0 3px color-mix(in srgb, var(--sc-accent) 45%, transparent)); }
      .scope .g { stroke: #eaf9ff; stroke-width: 1; }
      .tok.ship { height: 56px; border: 0; border-radius: 6px 6px 2px 2px; color: color-mix(in srgb, var(--sc-accent) 62%, #fff 10%);
        background: linear-gradient(0deg, color-mix(in srgb, var(--sc-accent) 13%, transparent), transparent 72%),
          repeating-linear-gradient(0deg, color-mix(in srgb, var(--sc-accent) 6%, transparent) 0 1px, transparent 1px 3px);
        box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--sc-accent) 45%, transparent); }
      .tok.ship svg { width: 24px; height: 24px; fill: currentColor; opacity: 0.75;
        filter: drop-shadow(0 0 3px color-mix(in srgb, var(--sc-accent) 55%, transparent));
        transition: transform 0.3s cubic-bezier(0.2, 0.7, 0.2, 1), opacity 0.3s ease; }
      .tok.ship small { font-size: max(0.72rem, var(--sc-fs-floor)); letter-spacing: 0.02em; text-transform: none; color: var(--sc-fg-2);
        max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 2px; }
      .tok.ship:not(:disabled):hover, .tok.ship:focus-visible { color: #d9f4ff; background: linear-gradient(0deg, color-mix(in srgb, var(--sc-accent) 26%, transparent), transparent 80%),
          repeating-linear-gradient(0deg, color-mix(in srgb, var(--sc-accent) 9%, transparent) 0 1px, transparent 1px 3px); }
      .tok.ship:not(:disabled):hover svg, .tok.ship:focus-visible svg { opacity: 1; transform: scale(1.14); }
      .tok.ship.answer { color: #eaf9ff; box-shadow: inset 0 -2px 0 var(--sc-accent), 0 0 14px color-mix(in srgb, var(--sc-accent) 30%, transparent); }
      .tok.ship.answer svg { opacity: 1; }
      .tok.ship.answer small { color: var(--sc-fg-0); }
      /* #490: the own pick reads at a glance — the comet track's own-tip language (.tok.on). */
      .tok.ship.mine { color: color-mix(in srgb, var(--sc-warning) 55%, #fff);
        background: linear-gradient(0deg, color-mix(in srgb, var(--sc-warning) 26%, transparent), color-mix(in srgb, var(--sc-warning) 6%, transparent) 80%);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sc-warning) 70%, #fff); }
      .tok.ship.mine.answer { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sc-warning) 70%, #fff), inset 0 -3px 0 var(--sc-accent),
          0 0 14px color-mix(in srgb, var(--sc-accent) 30%, transparent); }
      .tok.ship.mine svg { opacity: 1; filter: drop-shadow(0 0 3px color-mix(in srgb, var(--sc-warning) 55%, transparent)); }
      .tok.ship.mine small { color: var(--sc-fg-0); font-weight: 600; }
      /* ds-ok: non-text pointer mark above the own pick (8px), the guess twin of the comet over the tipped day. */
      .tok.ship.mine::after { content: ''; position: absolute; left: 50%; top: -10px; width: 8px; height: 6px; margin-left: -4px;
        background: var(--sc-warning); clip-path: polygon(0 0, 100% 0, 50% 100%);
        filter: drop-shadow(0 0 3px color-mix(in srgb, var(--sc-warning) 60%, transparent)); }
      /* The others stay legible after the answer is out; the answer and the own pick lead. */
      .tok.ship.dim { opacity: 0.6; }
      .tok.ship.ghost { opacity: 0.35; cursor: default; }
      .none { margin: 0; padding: var(--sc-space-3, 12px) 0; color: var(--sc-fg-2); font-size: max(0.85rem, var(--sc-fs-floor)); line-height: 1.45; max-width: var(--sc-measure, 60ch); }
      @media (max-width: 760px) { .tok.ship { flex: 0 0 64px; } }
      @media (prefers-reduced-motion: reduce) { .tok.ship svg { transition: none; } }
    `,
  ],
})
export class GuessTrackComponent {
  readonly patchLine = input.required<string>();
  readonly guess = input.required<VerseGuess>();
  /** Another map whose guess is still open (stored key), shown when this one is not open. */
  readonly nextLine = input<string | null>(null);
  /** Its display name (a renamed patch shows its current name). */
  readonly nextName = input<string | null>(null);
  /** Switch the map to {@link nextLine}. */
  readonly openLine = output<string>();

  private readonly api = inject(VerseApiService);
  private readonly undo = inject(UndoToastService);
  readonly rimK = RIM_K;
  readonly curve = railCurve(7, RIM_K, true);
  readonly placeholders = [0, 1, 2, 3, 4, 5, 6];
  readonly options = signal<readonly VerseGuessOption[]>([]);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly loadError = signal<string | null>(null);
  /** True once the options of the current patch line arrived without an error. */
  private readonly loaded = signal(false);
  /** The pick in its undo window or on its way, with the line it is for: the reader may look at other maps meanwhile. */
  private readonly heldPick = signal<{ readonly line: string; readonly className: string } | null>(null);
  /** The picked class of the shown patch while it is not answered yet. */
  readonly pending = computed(() => {
    const p = this.heldPick();
    return p?.line === this.patchLine() ? p.className : null;
  });
  /** The answer right after a guess, before the reloaded explorer state arrives. */
  private readonly answer = signal<string | null>(null);
  readonly short = shortShipName;

  readonly answered = computed(() => this.answer() !== null);
  readonly answerName = computed(() => this.guess().answerName ?? this.answer() ?? '');
  /**
   * Unavailable when the explorer state says so, or when the options call (the
   * fresher read) came back empty: an explorer state cached from before the
   * answer stopped resolving would otherwise leave seven ghost tokens forever.
   */
  readonly unavailable = computed(
    () => this.guess().state === 'unavailable' || (this.loaded() && !this.loadError() && this.options().length === 0),
  );
  readonly state = computed(() => (this.unavailable() ? 'unavailable' : this.guess().state));
  readonly headKey = computed(() => `starmap.guess.head.${this.state()}`);
  /**
   * No foot line once the guess was right (the header and the lit star say it)
   * nor when unavailable (the explanation stands in place of the rail).
   */
  readonly footKey = computed(() =>
    this.state() === 'correct' || this.state() === 'unavailable' ? null : `starmap.guess.foot.${this.state()}`,
  );

  constructor() {
    effect(() => {
      this.patchLine();
      const state = this.guess().state;
      this.answer.set(null);
      this.error.set(null);
      this.loaded.set(false);
      if (state !== 'unavailable') void this.load();
    });
  }

  async load(): Promise<void> {
    const line = this.patchLine();
    this.loadError.set(null);
    const r = await this.api.guessOptions(line);
    if (line !== this.patchLine()) return;
    if (r.ok) {
      this.options.set(r.data.options);
      this.loaded.set(true);
    } else this.loadError.set(r.errorKey);
  }

  /** Holds the pick in the undo window; the guess is sent when it closes. */
  pick(o: VerseGuessOption): void {
    if (this.guess().state !== 'open' || this.busy() || this.pending() !== null) return;
    const line = this.patchLine();
    this.error.set(null);
    const pick = { line, className: o.className };
    this.heldPick.set(pick);
    this.undo.offer({
      messageKey: 'starmap.guess.undoToast',
      messageParams: { name: o.name },
      commit: () => this.send(pick),
      onUndo: () => this.release(pick),
    });
  }

  /** Drops the marker of `pick`, never the one of a newer pick on another map. */
  private release(pick: { readonly line: string; readonly className: string }): void {
    if (this.heldPick() === pick) this.heldPick.set(null);
  }

  private async send(pick: { readonly line: string; readonly className: string }): Promise<void> {
    const { line, className } = pick;
    this.busy.set(true);
    const r = await this.api.submitGuess(line, className);
    this.busy.set(false);
    this.release(pick);
    if (line !== this.patchLine()) return;
    if (r.ok) this.answer.set(r.data.answerName);
    else this.error.set(r.errorKey);
  }
}
