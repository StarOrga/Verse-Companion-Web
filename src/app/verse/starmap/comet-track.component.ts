import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { currentPatchName } from '../data/patch-alias';
import { VerseApiService } from '../data/verse-api.service';
import type { VerseComet, VerseVersionComet } from '../data/verse.models';
import { formatDay } from './star-dome.component';
import { addDays, cometDays, cometWindowStart, railCurve, todayYmd } from './starmap.model';
import { COMET_STYLES, TRACK_STYLES } from './track-styles';

/** Day tokens on the comet rail. */
export const COMET_DAYS = 12;
/** Px the rail sinks per token² towards the dome centre. */
const RIM_K = 0.32;

/**
 * Komet: tip the day a patch goes LIVE with one click on a day token. The
 * server takes one tip per patch and closes tips once LIVE or an official date
 * exists — after that the rail is read-only and says why. The tip waits in an
 * undo window (UndoToastService) and is only sent when it closes.
 */
@Component({
  selector: 'sc-comet-track',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, ScTooltipDirective],
  template: `
    @let c = cur();
    <div class="head">
      <span class="kind"><span class="comet" [class]="'comet s-' + c.state" aria-hidden="true"></span>{{ 'starmap.comet.kind' | translate }}</span>
      @if (idle()) {
        <p class="quiet">{{ 'starmap.comet.noTip' | translate }}</p>
      } @else if (useVersion()) {
        <p class="quiet">
          @if (version()?.source; as src) { <span class="src">{{ 'starmap.comet.source.' + src | translate }}</span> }
          <span class="splinter-note">{{ 'starmap.comet.splinterNote' | translate }}</span>
        </p>
      }
      @if (!idle()) {
        <b>{{ headKey() | translate: { patch: patchName(), date: day(c.tippedDate, true) } }}</b>
        <button type="button" class="info" [attr.aria-label]="'starmap.comet.ruleAria' | translate"
                [scTooltip]="(useVersion() ? 'starmap.comet.ruleVersion' : 'starmap.comet.rule') | translate: { patch: patchName() }" scTooltipTier="help">i</button>
        <span class="state" [class.tip]="stateKey() === 'tipped'" [class.missed]="stateKey() === 'missed'">
          <i class="ring" [class.half]="stateKey() === 'tipped'" [class.done]="c.state === 'hit'" [class.closed]="c.state === 'miss' || stateKey() === 'missed' || (c.state === 'none' && c.locked)"></i>
          {{ 'starmap.comet.state.' + stateKey() | translate }}
        </span>
      }
    </div>
    @if (!idle()) {
    <div class="rail" [style.--k]="rimK + 'px'" [style.--rim]="curve().height + 'px'">
      @if (interactive()) {
        <button type="button" class="tok nav" [disabled]="!canBack()" (click)="shift(-7)"
                [attr.aria-label]="'starmap.comet.earlier' | translate" [scTooltip]="'starmap.comet.earlier' | translate" scTooltipTier="label"
                [style.--i]="0">‹</button>
      }
      @for (d of days(); track d.ymd; let i = $index) {
        <button type="button" class="tok" [class.win]="d.win" [class.on]="d.on" [style.--i]="interactive() ? i + 1 : i"
                [disabled]="!interactive() || busy() || pending() !== null || d.ymd <= today" [attr.aria-pressed]="d.on"
                [attr.aria-label]="'starmap.comet.dayAria' | translate: { date: day(d.ymd, true) }"
                (click)="tip(d.ymd)">
          @if (d.on) { <span class="comet fall" [class]="'comet fall s-' + c.state" aria-hidden="true"></span> }
          <small>{{ weekday(d.ymd) }}</small>{{ dayNum(d.ymd) }}
        </button>
      }
      @if (interactive()) {
        <button type="button" class="tok nav" (click)="shift(7)" [style.--i]="days().length + 1"
                [attr.aria-label]="'starmap.comet.later' | translate" [scTooltip]="'starmap.comet.later' | translate" scTooltipTier="label">›</button>
      }
      <svg class="curve" [attr.viewBox]="'0 0 100 ' + curve().height" preserveAspectRatio="none" [style.height.px]="curve().height" aria-hidden="true" focusable="false">
        <path [attr.d]="curve().d" vector-effect="non-scaling-stroke" />
      </svg>
    </div>
    }
    @if (error()) {
      <div class="foot"><span class="err" role="alert">{{ error()! | translate }}</span></div>
    }
  `,
  styles: [
    TRACK_STYLES,
    COMET_STYLES,
    `
      .state.missed { color: color-mix(in srgb, var(--sc-warning) 60%, #fff); }
      .state.missed .ring.closed { background: color-mix(in srgb, var(--sc-warning) 55%, transparent); }
      .tok.win { box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--sc-warning) 70%, transparent); }
      .tok.on { border-color: color-mix(in srgb, var(--sc-warning) 60%, #fff); color: var(--sc-fg-0);
        background: linear-gradient(180deg, color-mix(in srgb, var(--sc-warning) 24%, transparent), color-mix(in srgb, var(--sc-bg-1) 60%, transparent)); }
      .tok:disabled:not(.on) { color: var(--sc-fg-2); }
      .quiet { order: 10; flex-basis: 100%; margin: -4px 0 0; font-size: max(12px, 0.72rem); color: var(--sc-fg-2); display: flex; flex-wrap: wrap; gap: 4px 10px; }
      .tok.nav { flex: 0 0 28px; font-size: 1rem; }
      /* Phone: row 1 kind + mode pills + state, row 2 title + info, row 3 the source note. */
      @media (max-width: 560px) {
        .head { row-gap: 8px; }
        .state { order: 1; }
        .head > b { order: 2; flex: 1 1 calc(100% - 44px); min-width: 0; }
        .info { order: 3; }
        .quiet { margin: 0; }
      }
      @media (pointer: coarse) { .tok.nav { flex-basis: 48px; } }
    `,
  ],
})
export class CometTrackComponent {
  /** The patch line the tip is for (the upcoming line, or the map's own line). */
  readonly patchLine = input.required<string>();
  readonly comet = input.required<VerseComet>();
  /**
   * True on the newest map: the one patch the server has announced (an x.y.z on the
   * LIVE line, or a new line passed in as `patchLine`/`comet`) is tipped here. With
   * nothing announced and nothing recorded, the rail says there is no patch tip.
   */
  readonly current = input(false);
  /** The announced x.y.z patch of the LIVE line, when the server names one (absent before the migration). */
  readonly version = signal<VerseVersionComet | null>(null);
  /** The x.y.z comet is the target (the server never names a version and a new line at once). */
  readonly useVersion = computed(() => this.current() && this.version() !== null);
  /** Newest map, no announced patch, nothing recorded: no tip is possible right now. */
  readonly idle = computed(() => this.current() && !this.useVersion() && this.comet().state === 'none' && this.comet().locked);
  /** The comet under the rail: the x.y.z patch's or the line's. */
  readonly cur = computed<VerseComet>(() => (this.useVersion() ? this.version()?.comet : null) ?? this.comet());
  /** What a tip is placed on: `4.5` or `4.4.2`. */
  readonly target = computed(() => (this.useVersion() ? this.version()?.patchVersion : null) ?? this.patchLine());

  private readonly api = inject(VerseApiService);
  private readonly undo = inject(UndoToastService);
  private readonly t = inject(TranslateService);
  private readonly lang = toSignal(this.t.onLangChange.pipe(map((e) => e.lang)), {
    initialValue: this.t.getCurrentLang() || 'de',
  });

  private readonly i18n = inject(TranslateService);
  readonly today = todayYmd();
  readonly rimK = RIM_K;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** The tip in its undo window or on its way, with its patch: the reader may look at other maps meanwhile. */
  private readonly heldTip = signal<{ readonly line: string; readonly ymd: string } | null>(null);
  /** The tipped day of the shown patch while the server has not taken it yet. */
  readonly pending = computed(() => {
    const p = this.heldTip();
    return p?.line === this.target() ? p.ymd : null;
  });
  private readonly start = signal(addDays(this.today, 1));
  readonly interactive = computed(() => !this.idle() && this.cur().state === 'none' && !this.cur().locked);
  readonly days = computed(() => cometDays(this.start(), COMET_DAYS, this.cur().tippedDate ?? this.pending()));
  readonly canBack = computed(() => this.start() > addDays(this.today, 1));
  readonly curve = computed(() => railCurve(this.interactive() ? COMET_DAYS + 2 : COMET_DAYS, RIM_K, false));

  /** The patch under its current name (CIG renames: 4.11 became 5.0), "formerly" appended when renamed. */
  readonly patchName = computed(() => this.useVersion() ? this.versionName(this.target()) : this.lineName());

  /** The line under its current name, "formerly" appended when renamed. */
  lineName(): string {
    const line = this.patchLine();
    const now = currentPatchName(line);
    return now === line ? line : `${now} (${this.i18n.instant('starmap.comet.formerly', { patch: line })})`;
  }

  /** `4.11.1` as CIG now calls it (`5.0.1`); the former name is appended when renamed. */
  versionName(version: string): string {
    const [ma, mi, z] = version.split('.');
    const line = `${ma}.${mi}`;
    const now = currentPatchName(line);
    return now === line ? version : `${now}.${z} (${this.i18n.instant('starmap.comet.formerly', { patch: version })})`;
  }
  /** A tip whose day passed while the patch is still not LIVE was missed: the comet flew by, the patch did not come. */
  readonly missed = computed(() => {
    const c = this.cur();
    return c.state === 'tipped' && c.tippedDate !== null && c.tippedDate < this.today;
  });
  readonly stateKey = computed(() => {
    const c = this.cur();
    if (this.missed()) return 'missed';
    return c.state === 'none' && c.locked ? 'locked' : c.state;
  });
  readonly headKey = computed(() => {
    const c = this.cur();
    if (this.missed()) return 'starmap.comet.head.missed';
    if (c.state === 'none') return c.locked ? 'starmap.comet.head.closed' : 'starmap.comet.head.open';
    return `starmap.comet.head.${c.state}`;
  });

  constructor() {
    this.api.cometVersion().then((v) => this.version.set(v), () => this.version.set(null));
    effect(() => {
      const c = this.cur();
      this.patchLine();
      this.target();
      this.start.set(cometWindowStart(c.tippedDate ?? c.announcedDate, this.today, COMET_DAYS));
      this.error.set(null);
    });
  }

  shift(days: number): void {
    const next = addDays(this.start(), days);
    const min = addDays(this.today, 1);
    this.start.set(next < min ? min : next);
  }

  /** Holds the tip in the undo window; it is sent when the window closes. */
  tip(ymd: string): void {
    if (!this.interactive() || this.busy() || this.pending() !== null) return;
    const line = this.target();
    this.error.set(null);
    const tip = { line, ymd };
    this.heldTip.set(tip);
    this.undo.offer({
      messageKey: 'starmap.comet.undoToast',
      messageParams: { patch: this.patchName(), date: this.day(ymd, true) },
      commit: () => this.send(tip),
      onUndo: () => this.release(tip),
    });
  }

  /** Drops the marker of `tip`, never the one of a newer tip on another map. */
  private release(tip: { readonly line: string; readonly ymd: string }): void {
    if (this.heldTip() === tip) this.heldTip.set(null);
  }

  private async send(tip: { readonly line: string; readonly ymd: string }): Promise<void> {
    const { line, ymd } = tip;
    this.busy.set(true);
    try {
      const isVersion = /^\d+\.\d+\.\d+$/.test(line);
      const r = isVersion ? await this.api.submitVersionPrediction(line, ymd) : await this.api.submitPrediction(line, ymd);
      if (isVersion && r.ok) this.version.set(await this.api.cometVersion());
      if (!r.ok && line === this.target()) this.error.set(r.errorKey);
    } catch {
      if (line === this.target()) this.error.set('errors.generic');
    } finally {
      // A thrown request must never leave the rail disabled for good.
      this.busy.set(false);
      this.release(tip);
    }
  }

  day(ymd: string | null, weekday = false): string {
    return formatDay(ymd, this.lang(), weekday);
  }

  weekday(ymd: string): string {
    return new Intl.DateTimeFormat(this.lang() || 'de', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`));
  }

  dayNum(ymd: string): number {
    return Number(ymd.slice(8, 10));
  }
}
